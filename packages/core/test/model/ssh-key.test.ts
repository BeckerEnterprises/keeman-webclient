import { describe, expect, it } from "vitest";
import {
  authorizedKeyLine,
  normalizePrivateKey,
  privateKeyFileName,
  sshKeyInfo,
} from "../../src/model/ssh-key";
import { testKey } from "../ssh-keys";

describe("sshKeyInfo", () => {
  it("reads type, public key and comment of unencrypted keys", () => {
    for (const kind of ["ed25519", "ecdsa", "rsa2048"] as const) {
      const key = testKey(kind, { comment: `test ${kind}` });
      const info = sshKeyInfo(key.privateKey);
      expect(info, kind).toMatchObject({
        type: key.type,
        publicKey: key.publicKey,
        comment: `test ${kind}`,
        encrypted: false,
      });
      expect(info?.wire).toEqual(key.wire);
      if (info)
        expect(authorizedKeyLine(info)).toBe(`${key.publicKey} test ${kind}`);
    }
  });

  it("reads the public key of an encrypted key, without its comment", () => {
    const key = testKey("ed25519", { comment: "hidden", encrypted: true });
    const info = sshKeyInfo(key.privateKey);
    expect(info).toMatchObject({
      publicKey: key.publicKey,
      comment: "",
      encrypted: true,
    });
    if (info) expect(authorizedKeyLine(info)).toBe(key.publicKey);
  });

  it("accepts CRLF and white space around the key", () => {
    const key = testKey("ed25519");
    const text = `  \r\n${key.privateKey.replaceAll("\n", "\r\n")}\r\n `;
    expect(sshKeyInfo(text)?.publicKey).toBe(key.publicKey);
    expect(normalizePrivateKey(text)).toBe(key.privateKey.trim());
  });

  it("refuses everything else", () => {
    const key = testKey("ed25519").privateKey;
    const body = key.split("\n").slice(1, -2).join("");
    const bytes = Buffer.from(body, "base64");
    const reencode = (b: Buffer) =>
      `-----BEGIN OPENSSH PRIVATE KEY-----\n${b.toString("base64")}\n-----END OPENSSH PRIVATE KEY-----`;
    const wrongMagic = Buffer.from(bytes);
    wrongMagic[0] = 0x4f;
    const cases = [
      "",
      testKey("ed25519").publicKey,
      testKey("rsa1024").privateKey,
      key.replace("OPENSSH PRIVATE", "RSA PRIVATE"),
      key.replace(/\n[A-Za-z0-9+/]{10}/, "\n!!!!!!!!!!"),
      reencode(wrongMagic),
      reencode(bytes.subarray(0, 60)),
      `${key.trim()}\n${"A".repeat(17000)}`,
    ];
    for (const text of cases)
      expect(sshKeyInfo(text), text.slice(0, 40)).toBeUndefined();
  });

  it("names key files as ssh-keygen does", () => {
    expect(privateKeyFileName("ssh-ed25519")).toBe("id_ed25519");
    expect(privateKeyFileName("ssh-rsa")).toBe("id_rsa");
    expect(privateKeyFileName("ecdsa-sha2-nistp384")).toBe("id_ecdsa");
  });
});
