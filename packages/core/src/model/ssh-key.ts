/**
 * Private keys of SSH accesses in OpenSSH format (`openssh-key-v1`): the
 * public part and, for an unencrypted key, the comment, read without the SSH
 * core. Checking the private part, decrypting and signing are left to the
 * SSH core (WebAssembly).
 */

const BEGIN = "-----BEGIN OPENSSH PRIVATE KEY-----";
const END = "-----END OPENSSH PRIVATE KEY-----";
const MAGIC = "openssh-key-v1\0";
/** Longest stored key text. */
export const MAX_PRIVATE_KEY = 16384;
const MIN_RSA_BITS = 2048;
const TYPES = new Set([
  "ssh-ed25519",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "ssh-rsa",
]);

export interface SshKeyInfo {
  /** Key type, e.g. `ssh-ed25519`. */
  type: string;
  /** Wire format of the public key. */
  wire: Uint8Array;
  /** `<type> <base64>`, without comment. */
  publicKey: string;
  /** Comment of an unencrypted key; `""` otherwise. */
  comment: string;
  /** Protected with a passphrase. */
  encrypted: boolean;
}

class Reader {
  #at = 0;
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  uint32(): number | undefined {
    if (this.#at + 4 > this.#bytes.length) return undefined;
    const b = this.#bytes;
    const at = this.#at;
    this.#at += 4;
    return (
      ((b[at] ?? 0) * 0x1000000 +
        ((b[at + 1] ?? 0) << 16) +
        ((b[at + 2] ?? 0) << 8) +
        (b[at + 3] ?? 0)) >>>
      0
    );
  }

  string(): Uint8Array | undefined {
    const length = this.uint32();
    if (length === undefined || this.#at + length > this.#bytes.length)
      return undefined;
    const value = this.#bytes.subarray(this.#at, this.#at + length);
    this.#at += length;
    return value;
  }

  text(): string | undefined {
    const value = this.string();
    if (value === undefined) return undefined;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(value);
    } catch {
      return undefined;
    }
  }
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

/** Bits of an SSH `mpint` (big endian, maybe with a leading zero). */
function bits(value: Uint8Array): number {
  let i = 0;
  while (i < value.length && value[i] === 0) i++;
  if (i === value.length) return 0;
  return (value.length - i - 1) * 8 + (32 - Math.clz32(value[i] ?? 0));
}

/** Whether the public key blob is of a supported type and strong enough. */
function publicKeyType(wire: Uint8Array): string | undefined {
  const reader = new Reader(wire);
  const type = reader.text();
  if (type === undefined || !TYPES.has(type)) return undefined;
  if (type === "ssh-rsa") {
    const exponent = reader.string();
    const modulus = reader.string();
    if (!exponent || !modulus || bits(modulus) < MIN_RSA_BITS) return undefined;
  }
  return type;
}

/** Skips the private fields of `type` and returns the comment. */
function commentOf(reader: Reader, type: string): string | undefined {
  const fields =
    type === "ssh-ed25519" ? 2 : type === "ssh-rsa" ? 6 : /* ecdsa */ 3;
  for (let i = 0; i < fields; i++)
    if (reader.string() === undefined) return undefined;
  return reader.text();
}

/**
 * The public part of a private key in OpenSSH format, if it is one with
 * exactly one key of a supported type. Surrounding white space and CRLF
 * line ends are accepted.
 */
export function sshKeyInfo(text: string): SshKeyInfo | undefined {
  const value = normalizePrivateKey(text);
  if (
    value.length > MAX_PRIVATE_KEY ||
    !value.startsWith(BEGIN) ||
    !value.endsWith(END)
  )
    return undefined;
  const body = value.slice(BEGIN.length, -END.length).replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return undefined;
  const bytes = fromBase64(body);
  if (!bytes) return undefined;
  const magic = new TextDecoder().decode(bytes.subarray(0, MAGIC.length));
  if (magic !== MAGIC) return undefined;
  const reader = new Reader(bytes.subarray(MAGIC.length));
  const cipher = reader.text();
  const kdf = reader.text();
  const kdfOptions = reader.string();
  const count = reader.uint32();
  const wire = reader.string();
  const secret = reader.string();
  if (
    cipher === undefined ||
    kdf === undefined ||
    !kdfOptions ||
    count !== 1 ||
    !wire ||
    !secret
  )
    return undefined;
  const type = publicKeyType(wire);
  if (!type) return undefined;
  const encrypted = cipher !== "none";
  if (encrypted && (cipher !== "aes256-ctr" || kdf !== "bcrypt"))
    return undefined;
  if (!encrypted && kdf !== "none") return undefined;
  let comment = "";
  if (!encrypted) {
    const inner = new Reader(secret);
    const check1 = inner.uint32();
    const check2 = inner.uint32();
    if (check1 === undefined || check1 !== check2) return undefined;
    const innerWire = inner.string();
    if (innerWire === undefined) return undefined;
    // The inner type name must be the public key's.
    if (new TextDecoder().decode(innerWire) !== type) return undefined;
    const read = commentOf(inner, type);
    if (read === undefined) return undefined;
    comment = read;
  }
  return {
    type,
    wire: wire.slice(),
    publicKey: `${type} ${toBase64(wire)}`,
    comment,
    encrypted,
  };
}

/** Line ends LF, no white space at the start or the end. */
export function normalizePrivateKey(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

/** The line for `authorized_keys`: key and, if known, comment. */
export function authorizedKeyLine(info: SshKeyInfo): string {
  const comment = info.comment.replace(/[\r\n]+/g, " ").trim();
  return comment === "" ? info.publicKey : `${info.publicKey} ${comment}`;
}

/** Attachment name of a key in KDBX files, as `ssh-keygen` names them. */
export function privateKeyFileName(type: string): string {
  return type === "ssh-ed25519"
    ? "id_ed25519"
    : type === "ssh-rsa"
      ? "id_rsa"
      : "id_ecdsa";
}
