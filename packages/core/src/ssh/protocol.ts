/**
 * Messages between the page and the SSH worker, which runs the SSH core
 * (WebAssembly). The worker never sees the access token; it gets the
 * private key and the password only when it asks after the host key check.
 * A worker either runs one session or makes or checks one key.
 */

export interface SshStartOptions {
  user: string;
  cols: number;
  rows: number;
  /** Empty: the login shell. */
  command: string;
  /** Empty: all the SSH core accepts. */
  hostKeyAlgorithms: string[];
  /** Try the entry's private key first. */
  useKey: boolean;
}

/** A key made or checked by the SSH core. */
export type SshKeyResult =
  | {
      ok: true;
      /** OpenSSH format, unencrypted. */
      privateKey: string;
      /** For `authorized_keys`. */
      line: string;
      type: string;
      fingerprint: string;
    }
  | {
      ok: false;
      /** `failed`: the SSH core could not be loaded. */
      error: "invalid" | "passphrase" | "unsupported" | "failed";
    };

/** Page → worker. */
export type ToSshWorker =
  | { type: "start"; options: SshStartOptions }
  | { type: "feed"; bytes: Uint8Array }
  | { type: "eof" }
  | { type: "input"; bytes: Uint8Array }
  | { type: "resize"; cols: number; rows: number }
  | { type: "close" }
  | { type: "answer"; id: number; value: unknown }
  | { type: "generateKey"; comment: string }
  | { type: "inspectKey"; text: string; passphrase: string; comment: string };

export type SshQuestion =
  | { kind: "hostKey"; keyType: string; wire: Uint8Array }
  | { kind: "password" }
  | { kind: "privateKey" }
  /** `retry`: the one given before did not fit. */
  | { kind: "passphrase"; retry: boolean }
  | {
      kind: "interactive";
      name: string;
      instruction: string;
      questions: string[];
      echos: boolean[];
    };

/** How the SSH core ended a session. */
export type SshCoreEnd =
  | "closed"
  | "host_key_rejected"
  | "auth_failed"
  | "cancelled"
  | "disconnected"
  | "error";

/** Worker → page. */
export type FromSshWorker =
  | { type: "send"; bytes: Uint8Array }
  | { type: "ask"; id: number; question: SshQuestion }
  | { type: "banner"; text: string }
  | { type: "output"; bytes: Uint8Array }
  | { type: "ready" }
  | { type: "end"; kind: SshCoreEnd; detail: string }
  | { type: "key"; result: SshKeyResult }
  /** The SSH core could not be loaded. */
  | { type: "failed" };

const CORE_ENDS: readonly SshCoreEnd[] = [
  "closed",
  "host_key_rejected",
  "auth_failed",
  "cancelled",
  "disconnected",
  "error",
];

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

function question(value: unknown): SshQuestion | undefined {
  const q = record(value);
  if (!q) return undefined;
  if (q.kind === "password") return { kind: "password" };
  if (q.kind === "privateKey") return { kind: "privateKey" };
  if (q.kind === "passphrase" && typeof q.retry === "boolean")
    return { kind: "passphrase", retry: q.retry };
  if (
    q.kind === "hostKey" &&
    typeof q.keyType === "string" &&
    q.wire instanceof Uint8Array
  )
    return { kind: "hostKey", keyType: q.keyType, wire: q.wire };
  if (
    q.kind === "interactive" &&
    typeof q.name === "string" &&
    typeof q.instruction === "string" &&
    isStrings(q.questions) &&
    Array.isArray(q.echos) &&
    q.echos.every((e) => typeof e === "boolean") &&
    q.echos.length === q.questions.length
  )
    return {
      kind: "interactive",
      name: q.name,
      instruction: q.instruction,
      questions: q.questions,
      echos: q.echos,
    };
  return undefined;
}

const KEY_ERRORS = ["invalid", "passphrase", "unsupported", "failed"] as const;

function keyResult(value: unknown): SshKeyResult | undefined {
  const r = record(value);
  if (!r) return undefined;
  if (r.ok === false)
    return KEY_ERRORS.includes(r.error as (typeof KEY_ERRORS)[number])
      ? { ok: false, error: r.error as (typeof KEY_ERRORS)[number] }
      : undefined;
  if (
    r.ok === true &&
    typeof r.privateKey === "string" &&
    typeof r.line === "string" &&
    typeof r.type === "string" &&
    typeof r.fingerprint === "string"
  )
    return {
      ok: true,
      privateKey: r.privateKey,
      line: r.line,
      type: r.type,
      fingerprint: r.fingerprint,
    };
  return undefined;
}

/** A message of the worker, checked; anything else is ignored. */
export function parseFromSshWorker(value: unknown): FromSshWorker | undefined {
  const m = record(value);
  if (!m) return undefined;
  switch (m.type) {
    case "send":
    case "output":
      return m.bytes instanceof Uint8Array
        ? { type: m.type, bytes: m.bytes }
        : undefined;
    case "ask": {
      const q = question(m.question);
      return typeof m.id === "number" && q
        ? { type: "ask", id: m.id, question: q }
        : undefined;
    }
    case "banner":
      return typeof m.text === "string"
        ? { type: "banner", text: m.text }
        : undefined;
    case "ready":
    case "failed":
      return { type: m.type };
    case "key": {
      const result = keyResult(m.result);
      return result ? { type: "key", result } : undefined;
    }
    case "end":
      return CORE_ENDS.includes(m.kind as SshCoreEnd) &&
        typeof m.detail === "string"
        ? { type: "end", kind: m.kind as SshCoreEnd, detail: m.detail }
        : undefined;
    default:
      return undefined;
  }
}
