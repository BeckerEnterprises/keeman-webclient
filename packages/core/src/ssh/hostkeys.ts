/**
 * Host keys of SSH accesses: reading pasted lines, OpenSSH fingerprints,
 * the algorithms a stored key allows and the comparison with the key a host
 * presents. Stored as `<type> <base64>`.
 */
import { bytesEqual } from "../crypto/bytes";
import { isHostKey, MAX_HOST_KEYS } from "../model/ssh";

/** Key types the SSH core accepts, with the algorithms they allow. */
const ALGORITHMS: Record<string, readonly string[]> = {
  "ssh-ed25519": ["ssh-ed25519"],
  "ecdsa-sha2-nistp256": ["ecdsa-sha2-nistp256"],
  "ecdsa-sha2-nistp384": ["ecdsa-sha2-nistp384"],
  "ecdsa-sha2-nistp521": ["ecdsa-sha2-nistp521"],
  // RSA keys only with SHA-2 signatures.
  "ssh-rsa": ["rsa-sha2-512", "rsa-sha2-256"],
};

export function isKnownKeyType(type: string): boolean {
  return Object.hasOwn(ALGORITHMS, type);
}

function fromBase64(text: string): Uint8Array | undefined {
  try {
    const binary = atob(text);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The type named inside the wire format of a public key. */
function wireType(wire: Uint8Array): string | undefined {
  if (wire.length < 4) return undefined;
  const length =
    ((wire[0] ?? 0) << 24) |
    ((wire[1] ?? 0) << 16) |
    ((wire[2] ?? 0) << 8) |
    (wire[3] ?? 0);
  if (length <= 0 || length > 64 || wire.length < 4 + length) return undefined;
  return new TextDecoder().decode(wire.subarray(4, 4 + length));
}

export interface HostKey {
  type: string;
  wire: Uint8Array;
}

/** A stored key, if valid: known type, base64 matching its wire format. */
export function parseHostKey(key: string): HostKey | undefined {
  if (!isHostKey(key)) return undefined;
  const [type = "", data = ""] = key.split(" ");
  const wire = fromBase64(data);
  if (!wire || !isKnownKeyType(type) || wireType(wire) !== type)
    return undefined;
  return { type, wire };
}

/** The stored form of a key the host presented. */
export function hostKeyOf(type: string, wire: Uint8Array): string {
  return `${type} ${toBase64(wire)}`;
}

/** `SHA256:…` as OpenSSH shows it. */
export async function hostKeyFingerprint(key: HostKey): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", key.wire.slice()),
  );
  return `SHA256:${toBase64(digest).replace(/=+$/, "")}`;
}

/** Whether a presented key is one of the stored ones (same bytes). */
export function isTrustedHostKey(
  stored: readonly string[],
  presented: HostKey,
): boolean {
  return stored.some((key) => {
    const parsed = parseHostKey(key);
    return (
      parsed !== undefined &&
      parsed.type === presented.type &&
      bytesEqual(parsed.wire, presented.wire)
    );
  });
}

/**
 * Algorithms to offer for the stored keys, so the host shows one of them;
 * empty when there are none (then the SSH core offers all it accepts).
 */
export function hostKeyAlgorithms(stored: readonly string[]): string[] {
  const algorithms: string[] = [];
  for (const key of stored) {
    const parsed = parseHostKey(key);
    for (const algorithm of parsed ? (ALGORITHMS[parsed.type] ?? []) : [])
      if (!algorithms.includes(algorithm)) algorithms.push(algorithm);
  }
  return algorithms;
}

export interface PastedHostKeys {
  keys: string[];
  /** Lines with something in them that gave no key. */
  skipped: number;
}

/**
 * Keys of pasted lines from `ssh-keyscan`, `known_hosts` or a `.pub` file:
 * the first `<type> <base64>` pair of a line, without host names before and
 * comments after. Lines with `@cert-authority` or `@revoked` give no key.
 */
export function parsePastedHostKeys(text: string): PastedHostKeys {
  const keys: string[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const words = line.split(/\s+/);
    if (words[0]?.startsWith("@")) {
      skipped++;
      continue;
    }
    const index = words.findIndex((word) => isKnownKeyType(word));
    const key =
      index >= 0 ? `${words[index] ?? ""} ${words[index + 1] ?? ""}` : "";
    if (parseHostKey(key)) {
      if (!keys.includes(key)) keys.push(key);
    } else {
      skipped++;
    }
  }
  return { keys, skipped };
}

/** Adds keys that are not stored yet, up to the limit. */
export function withHostKeys(
  stored: readonly string[],
  added: readonly string[],
): { keys: string[]; full: boolean } {
  const keys = [...stored];
  let full = false;
  for (const key of added) {
    const parsed = parseHostKey(key);
    if (!parsed || isTrustedHostKey(keys, parsed)) continue;
    if (keys.length >= MAX_HOST_KEYS) {
      full = true;
      continue;
    }
    keys.push(key);
  }
  return { keys, full };
}
