import { describe, expect, it } from "vitest";
import { generateSshKey, inspectSshKey } from "../../src/ssh/keys";
import { parseFromSshWorker } from "../../src/ssh/protocol";
import { FakeWorker } from "./fakes";

const KEY = {
  ok: true,
  privateKey: "-----BEGIN OPENSSH PRIVATE KEY-----\n…",
  line: "ssh-ed25519 AAAA keeman",
  type: "ssh-ed25519",
  fingerprint: "SHA256:abc",
};

describe("SSH key tools", () => {
  it("make a key in a worker of their own and end it", async () => {
    const worker = new FakeWorker();
    const result = generateSshKey(() => worker, "keeman 2026-12-17");
    expect(worker.received).toEqual([
      { type: "generateKey", comment: "keeman 2026-12-17" },
    ]);
    worker.emit({ type: "key", result: KEY });
    expect(await result).toEqual(KEY);
    expect(worker.terminated).toBe(true);
  });

  it("check a key to import, with its passphrase", async () => {
    const worker = new FakeWorker();
    const result = inspectSshKey(() => worker, "text", "pass", "comment");
    expect(worker.received).toEqual([
      {
        type: "inspectKey",
        text: "text",
        passphrase: "pass",
        comment: "comment",
      },
    ]);
    // Malformed answers are ignored; the next one counts.
    worker.emit({ type: "key", result: { ok: false, error: "other" } });
    worker.emit({ type: "key", result: { ok: true, line: "x" } });
    worker.emit({ type: "key", result: { ok: false, error: "passphrase" } });
    expect(await result).toEqual({ ok: false, error: "passphrase" });
    expect(worker.terminated).toBe(true);
  });

  it("report a core that does not load", async () => {
    const failed = new FakeWorker();
    const first = generateSshKey(() => failed, "");
    failed.emit({ type: "failed" });
    expect(await first).toEqual({ ok: false, error: "failed" });
    const broken = new FakeWorker();
    const second = generateSshKey(() => broken, "");
    broken.fail();
    expect(await second).toEqual({ ok: false, error: "failed" });
  });

  it("check the new questions of the worker", () => {
    expect(
      parseFromSshWorker({
        type: "ask",
        id: 1,
        question: { kind: "privateKey" },
      }),
    ).toEqual({ type: "ask", id: 1, question: { kind: "privateKey" } });
    expect(
      parseFromSshWorker({
        type: "ask",
        id: 2,
        question: { kind: "passphrase", retry: true },
      }),
    ).toEqual({
      type: "ask",
      id: 2,
      question: { kind: "passphrase", retry: true },
    });
    expect(
      parseFromSshWorker({
        type: "ask",
        id: 3,
        question: { kind: "passphrase", retry: "yes" },
      }),
    ).toBeUndefined();
  });
});
