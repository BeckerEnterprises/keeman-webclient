import { describe, expect, it, vi } from "vitest";
import type { SshAccess } from "../../src/model/ssh";
import { parseHostKey } from "../../src/ssh/hostkeys";
import {
  SshSession,
  type SshEnd,
  type SshPhase,
  type SshSessionOptions,
} from "../../src/ssh/session";
import { FakeWorker, flush, socketFactory } from "./fakes";

const ED25519 =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICtU12ziNylK2qwWBz/VfPhUFKMMacuyOtGfL720k3ib";
const ED25519_FP = "SHA256:+6ImEEyLvzMtw0KItF7ZLW6KAOUJZujd+O3ilLuGUPE";
const ECDSA =
  "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEAeLPIGZqsKnyqVogZyMPha7eM83BfD/8bqFzGUs8Ud8zcl3lwCo3GiuyjDOmSlpm6YtrOY8+RncwI3+KtQ4VU=";
const ECDSA_FP = "SHA256:1qANxiGX4n23Wt2+srEdYEF7FOvYXN9b9X3v0Y+NRwk";

function wire(key: string): Uint8Array {
  const parsed = parseHostKey(key);
  if (!parsed) throw new Error("bad key");
  return parsed.wire;
}

function setup(
  access: Partial<SshAccess> = {},
  overrides: Partial<SshSessionOptions> = {},
) {
  const { sockets, factory } = socketFactory();
  const worker = new FakeWorker();
  const written: (string | Uint8Array)[] = [];
  const phases: [SshPhase, SshEnd | undefined][] = [];
  const confirmHostKey = vi.fn(() => Promise.resolve(true));
  const trustHostKey = vi.fn(() => Promise.resolve());
  const session = new SshSession({
    relay: {
      url: "wss://api.example.org/v1/ssh",
      socket: factory,
      token: () => Promise.resolve("token-1"),
      refresh: () => Promise.resolve(true),
    },
    spawnWorker: () => worker,
    access: {
      host: "web01.example.org",
      port: 2222,
      path: "",
      hostKeys: [],
      privateKey: "",
      ...access,
    },
    username: "deploy",
    password: "Seepferdchen 7!",
    cols: 100,
    rows: 30,
    terminal: { write: (data) => written.push(data) },
    confirmHostKey,
    trustHostKey,
    onPhase: (phase, end) => phases.push([phase, end]),
    passwordLabel: "Passwort",
    passphraseLabel: "Passphrase",
    ...overrides,
  });
  const connect = async () => {
    session.start();
    const socket = sockets[0];
    if (!socket) throw new Error("no socket");
    socket.open();
    await flush();
    socket.receive(JSON.stringify({ type: "ready" }));
    socket.receive(JSON.stringify({ type: "connected" }));
    return socket;
  };
  const text = () =>
    written
      .map((w) => (typeof w === "string" ? w : new TextDecoder().decode(w)))
      .join("");
  const answers = () => worker.of("answer");
  return {
    session,
    sockets,
    worker,
    phases,
    confirmHostKey,
    trustHostKey,
    connect,
    text,
    answers,
  };
}

describe("SSH session", () => {
  it("starts the SSH core after the relay connected and passes bytes both ways", async () => {
    const s = setup({ path: "/var/www" });
    s.session.resize(120, 40);
    const socket = await s.connect();
    expect(socket.messages[1]).toEqual({
      type: "connect",
      host: "web01.example.org",
      port: 2222,
    });
    expect(s.worker.of("start")).toEqual([
      {
        type: "start",
        options: {
          user: "deploy",
          cols: 120,
          rows: 40,
          command: `cd -- /var/www; exec "$SHELL" -l`,
          hostKeyAlgorithms: [],
          useKey: false,
        },
      },
    ]);
    socket.receive(new Uint8Array([1, 2]).buffer);
    expect(s.worker.of("feed")[0]?.bytes).toEqual(new Uint8Array([1, 2]));
    s.worker.emit({ type: "send", bytes: new Uint8Array([3]) });
    expect(socket.sent.at(-1)).toEqual(new Uint8Array([3]));
    s.session.resize(80, 24);
    expect(s.worker.of("resize")).toEqual([
      { type: "resize", cols: 80, rows: 24 },
    ]);
  });

  it("asks before trusting the first key, stores it and only then gives the password", async () => {
    const s = setup();
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "hostKey",
        keyType: "ssh-ed25519",
        wire: wire(ED25519),
      },
    });
    await vi.waitFor(() => {
      expect(s.answers()).toEqual([{ type: "answer", id: 1, value: true }]);
    });
    expect(s.confirmHostKey).toHaveBeenCalledWith({
      type: "ssh-ed25519",
      fingerprint: ED25519_FP,
    });
    expect(s.trustHostKey).toHaveBeenCalledWith(ED25519);
    expect(s.phases.map(([p]) => p)).toEqual(["connecting", "verifying"]);

    s.worker.emit({ type: "ask", id: 2, question: { kind: "password" } });
    await flush();
    expect(s.answers()[1]).toEqual({
      type: "answer",
      id: 2,
      value: "Seepferdchen 7!",
    });
    s.worker.emit({ type: "ready" });
    expect(s.session.phase).toBe("open");
    s.session.input("ls\r");
    expect(s.worker.of("input")[0]?.bytes).toEqual(
      new TextEncoder().encode("ls\r"),
    );
    s.worker.emit({
      type: "output",
      bytes: new TextEncoder().encode("total 0\r\n"),
    });
    expect(s.text()).toContain("total 0");
  });

  it("does not trust a key the user declines", async () => {
    const s = setup({}, { confirmHostKey: () => Promise.resolve(false) });
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "hostKey",
        keyType: "ssh-ed25519",
        wire: wire(ED25519),
      },
    });
    await vi.waitFor(() => {
      expect(s.answers()).toEqual([{ type: "answer", id: 1, value: false }]);
    });
    expect(s.trustHostKey).not.toHaveBeenCalled();
    s.worker.emit({ type: "end", kind: "host_key_rejected", detail: "" });
    expect(s.phases.at(-1)).toEqual(["ended", { reason: "host_key_rejected" }]);
    expect(s.worker.terminated).toBe(true);
  });

  it("accepts a stored key without asking", async () => {
    const s = setup({ hostKeys: [ECDSA, ED25519] });
    await s.connect();
    expect(s.worker.of("start")[0]?.options.hostKeyAlgorithms).toEqual([
      "ecdsa-sha2-nistp256",
      "ssh-ed25519",
    ]);
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "hostKey",
        keyType: "ssh-ed25519",
        wire: wire(ED25519),
      },
    });
    await flush();
    expect(s.confirmHostKey).not.toHaveBeenCalled();
    expect(s.answers()).toEqual([{ type: "answer", id: 1, value: true }]);
  });

  it("ends on a changed key with both fingerprints and never gives the password", async () => {
    const s = setup({ hostKeys: [ECDSA] });
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "hostKey",
        keyType: "ssh-ed25519",
        wire: wire(ED25519),
      },
    });
    await vi.waitFor(() => {
      expect(s.answers()).toEqual([{ type: "answer", id: 1, value: false }]);
    });
    expect(s.confirmHostKey).not.toHaveBeenCalled();
    s.worker.emit({ type: "end", kind: "host_key_rejected", detail: "" });
    expect(s.phases.at(-1)).toEqual([
      "ended",
      { reason: "host_key_changed", presented: ED25519_FP, stored: [ECDSA_FP] },
    ]);
    // A late question gets no answer.
    s.worker.emit({ type: "ask", id: 2, question: { kind: "password" } });
    await flush();
    expect(s.answers()).toHaveLength(1);
  });

  it("rejects keys of unknown types or with data of another type", async () => {
    const s = setup();
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "hostKey",
        keyType: "ssh-dss",
        wire: new Uint8Array([0, 0, 0, 7]),
      },
    });
    s.worker.emit({
      type: "ask",
      id: 2,
      question: { kind: "hostKey", keyType: "ssh-ed25519", wire: wire(ECDSA) },
    });
    await flush();
    expect(s.answers().map((a) => a.value)).toEqual([false, false]);
    expect(s.confirmHostKey).not.toHaveBeenCalled();
  });

  it("uses the stored password once, then asks in the terminal without echo", async () => {
    const s = setup();
    await s.connect();
    s.worker.emit({ type: "ask", id: 1, question: { kind: "password" } });
    await flush();
    s.worker.emit({ type: "ask", id: 2, question: { kind: "password" } });
    await flush();
    expect(s.text()).toBe("Passwort: ");
    s.session.input("ge");
    s.session.input("x\x7fheim");
    s.session.input("\x1b[D\r");
    await flush();
    expect(s.answers().map((a) => a.value)).toEqual([
      "Seepferdchen 7!",
      "geheim",
    ]);
    expect(s.text()).toBe("Passwort: \r\n");
    expect(s.phases.map(([p]) => p)).toEqual(["connecting", "login"]);
  });

  it("gives the private key, its passphrase from the password, then asks", async () => {
    const s = setup({ privateKey: "KEY TEXT" });
    await s.connect();
    expect(s.worker.of("start")[0]).toMatchObject({
      options: { useKey: true },
    });
    s.worker.emit({ type: "ask", id: 1, question: { kind: "privateKey" } });
    s.worker.emit({
      type: "ask",
      id: 2,
      question: { kind: "passphrase", retry: false },
    });
    await flush();
    s.worker.emit({
      type: "ask",
      id: 3,
      question: { kind: "passphrase", retry: true },
    });
    await flush();
    expect(s.text()).toBe("Passphrase: ");
    s.session.input("Seepferdchen\r");
    await flush();
    // The stored password is still there for the password login.
    s.worker.emit({ type: "ask", id: 4, question: { kind: "password" } });
    await flush();
    expect(s.answers().map((a) => a.value)).toEqual([
      "KEY TEXT",
      "Seepferdchen 7!",
      "Seepferdchen",
      "Seepferdchen 7!",
    ]);
    expect(s.phases.map(([p]) => p)).toEqual(["connecting", "login"]);
  });

  it("asks for the passphrase at once without a password", async () => {
    const s = setup({ privateKey: "KEY TEXT" }, { password: "" });
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: { kind: "passphrase", retry: false },
    });
    await flush();
    s.session.input("");
    await flush();
    expect(s.answers()).toEqual([{ type: "answer", id: 1, value: null }]);
    expect(s.text()).toBe("Passphrase: ^C\r\n");
  });

  it("installs a key with the fixed command and without the private key", async () => {
    const line = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA keeman";
    const s = setup(
      { privateKey: "KEY TEXT", path: "/var/www" },
      { install: line },
    );
    await s.connect();
    const start = s.worker.of("start")[0] as {
      options: { command: string; useKey: boolean };
    };
    expect(start.options.useKey).toBe(false);
    expect(start.options.command).toContain(`grep -qxF -- '${line}'`);
    expect(start.options.command).not.toContain("/var/www");
    s.worker.emit({ type: "ask", id: 1, question: { kind: "privateKey" } });
    await flush();
    expect(s.answers()).toEqual([{ type: "answer", id: 1, value: null }]);
  });

  it("asks in the terminal when the entry has no password and cancels on Ctrl+C", async () => {
    const s = setup({}, { password: "" });
    await s.connect();
    s.worker.emit({ type: "ask", id: 1, question: { kind: "password" } });
    await flush();
    s.session.input("abc\x03");
    await flush();
    expect(s.answers()).toEqual([{ type: "answer", id: 1, value: null }]);
    expect(s.text()).toBe("Passwort: ^C\r\n");
  });

  it("answers keyboard-interactive: the password once, other questions in the terminal", async () => {
    const s = setup();
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "interactive",
        name: "",
        instruction: "",
        questions: ["Password: "],
        echos: [false],
      },
    });
    await flush();
    s.worker.emit({
      type: "ask",
      id: 2,
      question: {
        kind: "interactive",
        name: "Two factor",
        instruction: "Use your app\nnow",
        questions: ["Verification code: ", "Device: "],
        echos: [false, true],
      },
    });
    await flush();
    s.session.input("123456\r");
    await flush();
    s.session.input("ab\x7f\x15phone\r");
    await flush();
    s.worker.emit({
      type: "ask",
      id: 3,
      question: {
        kind: "interactive",
        name: "",
        instruction: "",
        questions: [],
        echos: [],
      },
    });
    await flush();
    expect(s.answers().map((a) => a.value)).toEqual([
      ["Seepferdchen 7!"],
      ["123456", "phone"],
      [],
    ]);
    expect(s.text()).toBe(
      "Two factor\r\nUse your app\r\nnow\r\nVerification code: \r\nDevice: ab\b \b\b \bphone\r\n",
    );
  });

  it("stops keyboard-interactive when a question is cancelled", async () => {
    const s = setup({}, { password: "" });
    await s.connect();
    s.worker.emit({
      type: "ask",
      id: 1,
      question: {
        kind: "interactive",
        name: "",
        instruction: "",
        questions: ["Password: "],
        echos: [false],
      },
    });
    await flush();
    s.session.input("\x04");
    await flush();
    expect(s.answers()).toEqual([{ type: "answer", id: 1, value: null }]);
  });

  it("shows the banner and reports how the session ended", async () => {
    const s = setup();
    await s.connect();
    s.worker.emit({ type: "banner", text: "Welcome\nto web01\n" });
    expect(s.text()).toBe("Welcome\r\nto web01\r\n");
    s.worker.emit({ type: "end", kind: "closed", detail: "0" });
    expect(s.phases.at(-1)).toEqual([
      "ended",
      { reason: "exited", exitStatus: "0" },
    ]);
    s.session.close();
    expect(s.phases.filter(([p]) => p === "ended")).toHaveLength(1);
  });

  it.each([
    ["closed", "", { reason: "exited" }],
    ["auth_failed", "", { reason: "auth_failed" }],
    ["cancelled", "", { reason: "cancelled" }],
    ["error", "boom", { reason: "error" }],
    ["disconnected", "", { reason: "disconnected" }],
    ["host_key_rejected", "", { reason: "host_key_rejected" }],
  ] as const)("maps the end %s", async (kind, detail, end) => {
    const s = setup();
    await s.connect();
    s.worker.emit({ type: "end", kind, detail });
    expect(s.phases.at(-1)).toEqual(["ended", end]);
  });

  it("reports why the relay ended", async () => {
    const before = setup();
    before.session.start();
    before.sockets[0]?.closeFromServer(4404);
    expect(before.phases.at(-1)).toEqual(["ended", { reason: "unknown_host" }]);
    expect(before.worker.terminated).toBe(true);

    const during = setup();
    const socket = await during.connect();
    socket.closeFromServer(4410);
    expect(during.worker.of("eof")).toHaveLength(1);
    during.worker.emit({ type: "end", kind: "disconnected", detail: "" });
    expect(during.phases.at(-1)).toEqual(["ended", { reason: "idle" }]);

    const hostClosed = setup();
    const socket2 = await hostClosed.connect();
    socket2.closeFromServer(1000);
    hostClosed.worker.emit({ type: "end", kind: "disconnected", detail: "" });
    expect(hostClosed.phases.at(-1)).toEqual([
      "ended",
      { reason: "disconnected" },
    ]);
  });

  it("ends when the SSH core does not load or the worker fails", async () => {
    const failed = setup();
    await failed.connect();
    failed.worker.emit({ type: "failed" });
    expect(failed.phases.at(-1)).toEqual(["ended", { reason: "error" }]);

    const crashed = setup();
    await crashed.connect();
    crashed.worker.fail();
    expect(crashed.phases.at(-1)).toEqual(["ended", { reason: "error" }]);
  });

  it("refuses a host the URL parser rejects", () => {
    const s = setup({ host: "a b" });
    s.session.start();
    expect(s.sockets).toHaveLength(0);
    expect(s.phases.at(-1)).toEqual(["ended", { reason: "invalid_host" }]);
  });

  it("closing forgets the password, terminates the worker and closes the relay", async () => {
    const s = setup();
    const socket = await s.connect();
    s.worker.emit({ type: "ask", id: 1, question: { kind: "password" } });
    s.session.close();
    await flush();
    expect(s.answers()).toEqual([]);
    expect(s.worker.terminated).toBe(true);
    expect(socket.closedWith).toBe(1000);
    expect(s.phases.at(-1)).toEqual(["ended", { reason: "closed" }]);
    // Nothing more reaches the page.
    s.worker.emit({ type: "output", bytes: new Uint8Array([65]) });
    s.session.input("x");
    expect(s.text()).toBe("");
  });

  it("ignores malformed worker messages", async () => {
    const s = setup();
    await s.connect();
    for (const message of [
      null,
      "text",
      { type: "send", bytes: "no" },
      { type: "ask", id: "1", question: { kind: "password" } },
      { type: "ask", id: 1, question: { kind: "hostKey", keyType: 1 } },
      {
        type: "ask",
        id: 1,
        question: {
          kind: "interactive",
          name: "",
          instruction: "",
          questions: ["a"],
          echos: [],
        },
      },
      { type: "ask", id: 1, question: null },
      { type: "banner", text: 1 },
      { type: "end", kind: "weird", detail: "" },
      { type: "unknown" },
    ])
      s.worker.emit(message);
    await flush();
    expect(s.answers()).toEqual([]);
    expect(s.session.phase).toBe("connecting");
  });
});
