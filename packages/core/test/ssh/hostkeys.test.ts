import { describe, expect, it } from "vitest";
import {
  hostKeyAlgorithms,
  hostKeyFingerprint,
  hostKeyOf,
  isTrustedHostKey,
  parseHostKey,
  parsePastedHostKeys,
  withHostKeys,
} from "../../src/ssh/hostkeys";

// Public test keys; the fingerprints are those of `ssh-keygen -lf`.
const ED25519 =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICtU12ziNylK2qwWBz/VfPhUFKMMacuyOtGfL720k3ib";
const ED25519_FP = "SHA256:+6ImEEyLvzMtw0KItF7ZLW6KAOUJZujd+O3ilLuGUPE";
const ECDSA =
  "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEAeLPIGZqsKnyqVogZyMPha7eM83BfD/8bqFzGUs8Ud8zcl3lwCo3GiuyjDOmSlpm6YtrOY8+RncwI3+KtQ4VU=";
const ECDSA_FP = "SHA256:1qANxiGX4n23Wt2+srEdYEF7FOvYXN9b9X3v0Y+NRwk";

describe("host keys", () => {
  it("reads stored keys and computes OpenSSH fingerprints", async () => {
    const ed = parseHostKey(ED25519);
    const ec = parseHostKey(ECDSA);
    expect(ed?.type).toBe("ssh-ed25519");
    expect(ec?.type).toBe("ecdsa-sha2-nistp256");
    if (!ed || !ec) throw new Error("not parsed");
    expect(await hostKeyFingerprint(ed)).toBe(ED25519_FP);
    expect(await hostKeyFingerprint(ec)).toBe(ECDSA_FP);
    expect(hostKeyOf(ed.type, ed.wire)).toBe(ED25519);
  });

  it("rejects unknown types, broken base64 and a type that differs from the key data", () => {
    expect(parseHostKey("ssh-dss AAAAB3NzaC1kc3M=")).toBeUndefined();
    expect(parseHostKey("ssh-ed25519 !!!")).toBeUndefined();
    expect(parseHostKey("ssh-ed25519 ####")).toBeUndefined();
    // ECDSA data under the Ed25519 type.
    expect(
      parseHostKey(`ssh-ed25519 ${ECDSA.split(" ")[1] ?? ""}`),
    ).toBeUndefined();
    expect(parseHostKey("ssh-ed25519 AAAA")).toBeUndefined();
    expect(parseHostKey("ssh-ed25519 AAAAAAAA")).toBeUndefined();
  });

  it("compares presented keys by type and bytes", () => {
    const ed = parseHostKey(ED25519);
    const ec = parseHostKey(ECDSA);
    if (!ed || !ec) throw new Error("not parsed");
    expect(isTrustedHostKey([ECDSA, ED25519], ed)).toBe(true);
    expect(isTrustedHostKey([ECDSA], ed)).toBe(false);
    expect(isTrustedHostKey(["broken"], ec)).toBe(false);
    expect(isTrustedHostKey([], ec)).toBe(false);
  });

  it("offers the algorithms of the stored keys, RSA only with SHA-2", () => {
    expect(hostKeyAlgorithms([])).toEqual([]);
    expect(hostKeyAlgorithms([ECDSA, ED25519, ECDSA])).toEqual([
      "ecdsa-sha2-nistp256",
      "ssh-ed25519",
    ]);
    const rsa = parsePastedHostKeys(
      "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAAQC7",
    ).keys;
    expect(rsa).toHaveLength(1);
    expect(hostKeyAlgorithms(rsa)).toEqual(["rsa-sha2-512", "rsa-sha2-256"]);
    expect(hostKeyAlgorithms(["broken key"])).toEqual([]);
  });

  it("reads pasted lines of ssh-keyscan, known_hosts and .pub files", () => {
    const text = [
      "# web01.example.org:22 SSH-2.0-OpenSSH_9.9",
      `web01.example.org ${ED25519}`,
      `[web01.example.org]:2222,192.0.2.10 ${ECDSA}`,
      `|1|abc=|def= ${ED25519}`,
      `${ED25519} root@web01`,
      `@cert-authority *.example.org ${ECDSA}`,
      `@revoked * ${ECDSA}`,
      "",
      "no key here",
      "ssh-rsa",
    ].join("\r\n");
    expect(parsePastedHostKeys(text)).toEqual({
      keys: [ED25519, ECDSA],
      skipped: 4,
    });
  });

  it("adds keys once, up to eight", () => {
    expect(withHostKeys([ED25519], [ED25519, ECDSA, "broken"])).toEqual({
      keys: [ED25519, ECDSA],
      full: false,
    });
    const eight = Array.from({ length: 8 }, () => ED25519);
    expect(withHostKeys(eight, [ECDSA])).toEqual({ keys: eight, full: true });
  });
});
