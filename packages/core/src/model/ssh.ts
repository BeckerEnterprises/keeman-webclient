/**
 * SSH access of an entry: host, port, directory, the host keys the user
 * trusted and the entry's own private key. Login name and password are
 * those of the entry. Also the `ssh` command to copy, the command that
 * installs the public key and the `ssh://` URI of KDBX files.
 */
import { isJsonObject, type JsonObject } from "../crypto/bytes";
import { clone, own, setOwn } from "./json";
import { normalizePrivateKey, sshKeyInfo } from "./ssh-key";

export interface SshAccess {
  host: string;
  port: number;
  /** Directory after the login; empty for the home directory. */
  path: string;
  /** OpenSSH public keys (`<type> <base64>`) without comment. */
  hostKeys: string[];
  /** Private key in OpenSSH format; `""`: none. */
  privateKey: string;
}

/** A stored value that breaks the rules: kept, but not usable. */
export type SshValue = SshAccess | "invalid" | null;

export type SshProblemKind =
  | "ssh_host_missing"
  | "ssh_host_invalid"
  | "ssh_port_invalid"
  | "ssh_path_invalid"
  | "ssh_key_invalid";

export const SSH_DEFAULT_PORT = 22;
export const MAX_HOST_KEYS = 8;
const MAX_HOST = 253;
const MAX_PATH = 4096;
const MAX_HOST_KEY = 16384;
// A host never starts with `-`, so `ssh` cannot take it for an option.
const HOSTNAME = /^[\p{L}\p{N}_][\p{L}\p{N}._-]*$/u;
const IPV6 = /^[0-9A-Fa-f.:]*:[0-9A-Fa-f.:]*$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const HOST_KEY = /^[a-z0-9][a-z0-9@.-]* [A-Za-z0-9+/]+={0,3}$/;
// Arguments with other characters are quoted for a POSIX shell.
const SHELL_SAFE = /^[A-Za-z0-9@%+=:,./_-]+$/;

function codePoints(value: string): number {
  return Array.from(value).length;
}

/** Case-insensitive comparison of hosts. */
function fold(value: string): string {
  return value.toUpperCase().toLowerCase();
}

export function isSshHost(host: string): boolean {
  return (
    host !== "" &&
    codePoints(host) <= MAX_HOST &&
    (HOSTNAME.test(host) || IPV6.test(host))
  );
}

export function isSshPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function isSshPath(path: string): boolean {
  return codePoints(path) <= MAX_PATH && !CONTROL.test(path);
}

export function isHostKey(key: string): boolean {
  return key.length <= MAX_HOST_KEY && HOST_KEY.test(key);
}

/** The stored `ssh` value: `null` when missing or `null`. */
export function parseSsh(value: unknown): SshValue {
  if (value === undefined || value === null) return null;
  if (!isJsonObject(value)) return "invalid";
  const host = own(value, "host");
  const port = own(value, "port") ?? SSH_DEFAULT_PORT;
  const path = own(value, "path") ?? "";
  const hostKeys = own(value, "hostKeys") ?? [];
  const privateKey = own(value, "privateKey") ?? "";
  if (
    typeof host !== "string" ||
    !isSshHost(host) ||
    typeof port !== "number" ||
    !isSshPort(port) ||
    typeof path !== "string" ||
    !isSshPath(path) ||
    !Array.isArray(hostKeys) ||
    hostKeys.length > MAX_HOST_KEYS ||
    !(hostKeys as unknown[]).every(
      (key) => typeof key === "string" && isHostKey(key),
    ) ||
    typeof privateKey !== "string" ||
    (privateKey !== "" && !sshKeyInfo(privateKey))
  )
    return "invalid";
  return {
    host,
    port,
    path,
    hostKeys: [...(hostKeys as string[])],
    privateKey,
  };
}

/**
 * The editor's value as it would be stored: host without surrounding
 * spaces, an empty access as `null`. Values that break the rules stay,
 * so that `sshProblems` can name them.
 */
export function normalizeSsh(draft: SshValue): SshValue {
  if (draft === null || draft === "invalid") return draft;
  const host = draft.host.trim();
  const privateKey = normalizePrivateKey(draft.privateKey);
  if (
    host === "" &&
    draft.port === SSH_DEFAULT_PORT &&
    draft.path === "" &&
    privateKey === ""
  )
    return null;
  return { ...draft, host, hostKeys: [...draft.hostKeys], privateKey };
}

/** Save rules for a new or changed access. */
export function sshProblems(draft: SshValue): SshProblemKind[] {
  const value = normalizeSsh(draft);
  if (value === null || value === "invalid") return [];
  const problems: SshProblemKind[] = [];
  if (value.host === "") problems.push("ssh_host_missing");
  else if (!isSshHost(value.host)) problems.push("ssh_host_invalid");
  if (!isSshPort(value.port)) problems.push("ssh_port_invalid");
  if (!isSshPath(value.path)) problems.push("ssh_path_invalid");
  if (value.privateKey !== "" && !sshKeyInfo(value.privateKey))
    problems.push("ssh_key_invalid");
  return problems;
}

export function sameSsh(a: SshValue, b: SshValue): boolean {
  if (a === null || a === "invalid" || b === null || b === "invalid")
    return a === b;
  return (
    a.host === b.host &&
    a.port === b.port &&
    a.path === b.path &&
    a.hostKeys.length === b.hostKeys.length &&
    a.hostKeys.every((key, i) => key === b.hostKeys[i]) &&
    a.privateKey === b.privateKey
  );
}

/**
 * The stored value for a valid, normalised access: unknown keys of the
 * stored object stay. Host keys belong to their target: when the host or
 * port of a stored access change, its stored keys are dropped; keys added
 * in the same edit stay.
 */
export function storedSsh(
  next: SshAccess | null,
  storedRaw: unknown,
  stored: SshValue,
): JsonObject | null {
  if (next === null) return null;
  const result = isJsonObject(storedRaw) ? clone(storedRaw) : {};
  const otherTarget =
    stored !== null &&
    stored !== "invalid" &&
    (fold(stored.host) !== fold(next.host) || stored.port !== next.port);
  setOwn(result, "host", next.host);
  setOwn(result, "port", next.port);
  setOwn(result, "path", next.path);
  const oldKeys = otherTarget ? stored.hostKeys : [];
  setOwn(
    result,
    "hostKeys",
    next.hostKeys.filter((key) => !oldKeys.includes(key)),
  );
  // The key belongs to the entry, not to the host: it stays with it.
  if (next.privateKey === "") Reflect.deleteProperty(result, "privateKey");
  else setOwn(result, "privateKey", next.privateKey);
  return result;
}

function shellQuote(arg: string): string {
  return SHELL_SAFE.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** The directory as an argument of `cd` on the host; `~/` stays unquoted. */
function remoteDirectory(path: string): string {
  return path.startsWith("~/")
    ? `~/${path.length > 2 ? shellQuote(path.slice(2)) : ""}`
    : shellQuote(path);
}

/**
 * The command that starts the login shell in the directory; empty for the
 * home directory. Needs a POSIX shell on the host.
 */
export function sshRemoteCommand(access: SshAccess): string {
  return access.path === "" || access.path === "~"
    ? ""
    : `cd -- ${remoteDirectory(access.path)}; exec "$SHELL" -l`;
}

/**
 * Installs a public key on the host like `ssh-copy-id`: `~/.ssh` and
 * `authorized_keys` with mode 700/600, a missing final line end added, the
 * line appended only if it is not there yet. Needs a POSIX shell.
 */
export function authorizedKeysInstallCommand(line: string): string {
  const quoted = `'${line.replaceAll("'", `'\\''`)}'`;
  const file = "~/.ssh/authorized_keys";
  return [
    "umask 077",
    `mkdir -p ~/.ssh && touch ${file}`,
    `{ [ ! -s ${file} ] || [ -z "$(tail -c 1 ${file})" ] || echo >> ${file}; }`,
    `{ grep -qxF -- ${quoted} ${file} || printf '%s\\n' ${quoted} >> ${file}; }`,
  ].join(" && ");
}

/** The command line to copy, for a POSIX shell. */
export function sshCommand(access: SshAccess, username: string): string {
  const target = username === "" ? access.host : `${username}@${access.host}`;
  const args = ["ssh", "-p", String(access.port)];
  const command = sshRemoteCommand(access);
  if (command === "") args.push("--", target);
  else args.push("-t", "--", target, command);
  return args.map(shellQuote).join(" ");
}

/** `user@host:port` for display; IPv6 in brackets when a port follows. */
export function sshTarget(access: SshAccess, username: string): string {
  const host = access.host.includes(":") ? `[${access.host}]` : access.host;
  return `${username === "" ? "" : `${username}@`}${host}:${String(access.port)}`;
}

function encodeSegments(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** `ssh://<host>:<port><path>` as written to KDBX files. */
export function sshUri(access: SshAccess): string {
  const host = access.host.includes(":")
    ? `[${access.host}]`
    : encodeURIComponent(access.host);
  const { path } = access;
  const suffix =
    path === ""
      ? ""
      : path.startsWith("/")
        ? encodeSegments(path)
        : path === "~" || path.startsWith("~/")
          ? `/${encodeSegments(path)}`
          : `/~/${encodeSegments(path)}`;
  return `ssh://${host}:${String(access.port)}${suffix}`;
}

export interface SshUriParts {
  username: string;
  host: string;
  port: number;
  path: string;
}

/** An `ssh://` URI, or `undefined` if it is none or breaks the rules. */
export function parseSshUri(text: string): SshUriParts | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "ssh:" || url.search !== "" || url.hash !== "")
    return undefined;
  try {
    const raw = url.hostname;
    const host =
      raw.startsWith("[") && raw.endsWith("]")
        ? raw.slice(1, -1)
        : decodeURIComponent(raw);
    const port = url.port === "" ? SSH_DEFAULT_PORT : Number(url.port);
    const pathname = decodeURIComponent(url.pathname);
    const path =
      pathname === "/~"
        ? "~"
        : pathname.startsWith("/~/")
          ? pathname.slice(1)
          : pathname;
    const username = decodeURIComponent(url.username);
    if (!isSshHost(host) || !isSshPort(port) || !isSshPath(path))
      return undefined;
    return { username, host, port, path };
  } catch {
    return undefined;
  }
}

const TARGET =
  /^(?:([^@\s]+)@)?(\[[0-9A-Fa-f:.]+\]|[^\s@:[\]/]+)(?::([0-9]{1,5}))?$/;

/**
 * Pasted text that names more than a host: `[user@]host[:port]` (IPv6 in
 * brackets) or an `ssh://` URI. `undefined` for anything else.
 */
export function parseSshPaste(
  text: string,
): (Partial<SshUriParts> & { host: string }) | undefined {
  const value = text.trim();
  if (/^ssh:\/\//i.test(value)) {
    const parts = parseSshUri(value);
    if (!parts) return undefined;
    const { username, ...rest } = parts;
    return username === "" ? rest : parts;
  }
  const match = TARGET.exec(value);
  if (!match || (match[1] === undefined && match[3] === undefined))
    return undefined;
  const bracketed = match[2] ?? "";
  const host = bracketed.startsWith("[") ? bracketed.slice(1, -1) : bracketed;
  const port = match[3] === undefined ? undefined : Number(match[3]);
  if (!isSshHost(host) || (port !== undefined && !isSshPort(port)))
    return undefined;
  return {
    host,
    ...(match[1] === undefined ? {} : { username: match[1] }),
    ...(port === undefined ? {} : { port }),
  };
}

/** Host keys of a KDBX CustomData value: one per line, valid ones only. */
export function hostKeysOfText(text: string | null): string[] {
  if (text === null) return [];
  const keys: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const key = line.trim();
    if (isHostKey(key) && !keys.includes(key)) keys.push(key);
    if (keys.length === MAX_HOST_KEYS) break;
  }
  return keys;
}
