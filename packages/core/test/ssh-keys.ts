/**
 * Private keys in OpenSSH format made at test time (no key material in the
 * repository): Ed25519, ECDSA P-256 and RSA, unencrypted or with an
 * "encrypted" private part (random bytes; only the public part is read).
 */
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";

function u32(n: number): Uint8Array {
  return new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function str(value: Uint8Array | string): Uint8Array {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  return concat(u32(bytes.length), bytes);
}

/** An SSH mpint from big-endian bytes. */
function mpint(bytes: Uint8Array): Uint8Array {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const trimmed = bytes.subarray(i);
  return str(
    (trimmed[0] ?? 0) & 0x80 ? concat(new Uint8Array([0]), trimmed) : trimmed,
  );
}

function b64url(value: string | undefined): Uint8Array {
  return new Uint8Array(Buffer.from(value ?? "", "base64url"));
}

export type TestKeyKind = "ed25519" | "ecdsa" | "rsa2048" | "rsa1024";

export interface TestKey {
  privateKey: string;
  /** `<type> <base64>`, without comment. */
  publicKey: string;
  type: string;
  wire: Uint8Array;
  fingerprint: string;
}

function parts(kind: TestKeyKind): {
  type: string;
  wire: Uint8Array;
  secret: Uint8Array[];
} {
  if (kind === "ed25519") {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pub = b64url(publicKey.export({ format: "jwk" }).x);
    const seed = b64url(privateKey.export({ format: "jwk" }).d);
    const type = "ssh-ed25519";
    return {
      type,
      wire: concat(str(type), str(pub)),
      secret: [str(pub), str(concat(seed, pub))],
    };
  }
  if (kind === "ecdsa") {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = privateKey.export({ format: "jwk" });
    const q = concat(new Uint8Array([4]), b64url(jwk.x), b64url(jwk.y));
    const type = "ecdsa-sha2-nistp256";
    return {
      type,
      wire: concat(str(type), str("nistp256"), str(q)),
      secret: [str("nistp256"), str(q), mpint(b64url(jwk.d))],
    };
  }
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: kind === "rsa2048" ? 2048 : 1024,
  });
  const jwk = privateKey.export({ format: "jwk" });
  const [n, e, d, p, q, qi] = [jwk.n, jwk.e, jwk.d, jwk.p, jwk.q, jwk.qi].map(
    (v) => mpint(b64url(v)),
  ) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  const type = "ssh-rsa";
  return {
    type,
    wire: concat(str(type), e, n),
    secret: [n, e, d, qi, p, q],
  };
}

/** A key of `kind`; `encrypted` writes an aes256-ctr/bcrypt header. */
export function testKey(
  kind: TestKeyKind,
  options: { comment?: string; encrypted?: boolean } = {},
): TestKey {
  const { type, wire, secret } = parts(kind);
  const check = randomBytes(4);
  let section = concat(
    check,
    check,
    str(type),
    ...secret,
    str(options.comment ?? ""),
  );
  for (let pad = 1; section.length % 8 !== 0; pad++)
    section = concat(section, new Uint8Array([pad]));
  const encrypted = options.encrypted === true;
  if (encrypted)
    section = new Uint8Array(randomBytes(Math.ceil(section.length / 16) * 16));
  const container = concat(
    new TextEncoder().encode("openssh-key-v1\0"),
    str(encrypted ? "aes256-ctr" : "none"),
    str(encrypted ? "bcrypt" : "none"),
    encrypted ? str(concat(str(randomBytes(16)), u32(16))) : str(""),
    u32(1),
    str(wire),
    str(section),
  );
  const body = Buffer.from(container)
    .toString("base64")
    .replace(/.{70}/g, "$&\n");
  const digest = createHash("sha256").update(wire).digest("base64");
  return {
    privateKey: `-----BEGIN OPENSSH PRIVATE KEY-----\n${body.trim()}\n-----END OPENSSH PRIVATE KEY-----\n`,
    publicKey: `${type} ${Buffer.from(wire).toString("base64")}`,
    type,
    wire,
    fingerprint: `SHA256:${digest.replace(/=+$/, "")}`,
  };
}
