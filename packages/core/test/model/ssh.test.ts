import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyEntryEdit,
  draftOf,
  emptyDraft,
  inspectEntry,
  newEntry,
  validateEntryDraft,
  type Entry,
  type SaveContext,
} from "../../src/model/entry";
import { testKey } from "../ssh-keys";
import {
  authorizedKeysInstallCommand,
  hostKeysOfText,
  normalizeSsh,
  parseSsh,
  parseSshPaste,
  parseSshUri,
  sshCommand,
  sshProblems,
  sshTarget,
  sshUri,
  type SshAccess,
} from "../../src/model/ssh";

const GROUP = "0192b3a4-5c6d-7e8f-9a0b-000000000002";
const USER = "0192b3a4-5c6d-7e8f-9a0b-000000000009";
const KEY_A = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA";
const KEY_B = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTY=";
const KEY_C =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICtU12ziNylK2qwWBz/VfPhUFKMMacuyOtGfL720k3ib";

let counter = 0;
function context(): SaveContext {
  return {
    stamp: { now: "2026-12-09T08:00:00.000Z", userId: USER },
    historyMaxItems: 10,
    newId: () =>
      `0192b3a4-5c6d-7e8f-9a0b-${(++counter).toString().padStart(12, "0")}`,
  };
}

function ok(raw: Record<string, unknown>): Entry {
  const inspected = inspectEntry(raw);
  if (inspected.status !== "ok") throw new Error("corrupt");
  return inspected.value;
}

function access(more: Partial<SshAccess> = {}): SshAccess {
  return {
    host: "web01.example.org",
    port: 22,
    path: "",
    hostKeys: [],
    privateKey: "",
    ...more,
  };
}

describe("parseSsh", () => {
  it("reads a valid access with defaults", () => {
    expect(parseSsh(undefined)).toBeNull();
    expect(parseSsh(null)).toBeNull();
    expect(parseSsh({ host: "web01" })).toEqual({
      host: "web01",
      port: 22,
      path: "",
      hostKeys: [],
      privateKey: "",
    });
    expect(
      parseSsh({
        host: "2001:db8::1",
        port: 2222,
        path: "~/app",
        hostKeys: [KEY_A],
        extra: true,
      }),
    ).toEqual({
      host: "2001:db8::1",
      port: 2222,
      path: "~/app",
      hostKeys: [KEY_A],
      privateKey: "",
    });
    expect(parseSsh({ host: "bücher.example" })).not.toBe("invalid");
  });

  it("marks values that break the rules as invalid", () => {
    for (const value of [
      "ssh://web01",
      [],
      {},
      { host: "" },
      { host: "-oProxyCommand=x" },
      { host: "web 01" },
      { host: "a@b" },
      { host: "x".repeat(254) },
      { host: "web01", port: 0 },
      { host: "web01", port: 65536 },
      { host: "web01", port: 22.5 },
      { host: "web01", port: "22" },
      { host: "web01", path: "a\nb" },
      { host: "web01", path: "x".repeat(4097) },
      { host: "web01", hostKeys: "x" },
      { host: "web01", hostKeys: ["not a key"] },
      { host: "web01", hostKeys: ["ssh-ed25519 AAAA comment"] },
      { host: "web01", hostKeys: Array.from({ length: 9 }, () => KEY_A) },
    ])
      expect(parseSsh(value), JSON.stringify(value).slice(0, 60)).toBe(
        "invalid",
      );
  });
});

describe("save rules", () => {
  it("treats an empty access as none and names each problem", () => {
    expect(normalizeSsh(access({ host: "  " }))).toBeNull();
    expect(sshProblems(access({ host: " ", path: "/srv" }))).toEqual([
      "ssh_host_missing",
    ]);
    expect(sshProblems(access({ host: "", port: 2222 }))).toEqual([
      "ssh_host_missing",
    ]);
    expect(
      sshProblems(access({ host: "-x", port: Number.NaN, path: "a\u0007" })),
    ).toEqual(["ssh_host_invalid", "ssh_port_invalid", "ssh_path_invalid"]);
    expect(sshProblems(access({ host: " web01 " }))).toEqual([]);
  });

  it("checks only a new or changed access in the entry draft", () => {
    const draft = { ...emptyDraft(), ssh: access({ host: "a b" }) };
    expect(validateEntryDraft(draft, undefined)).toEqual([
      { kind: "ssh_host_invalid" },
    ]);
    const stored = ok({
      schema: 1,
      seq: 1,
      parentId: GROUP,
      ssh: { host: "-bad" },
    });
    expect(stored.ssh).toBe("invalid");
    expect(validateEntryDraft(draftOf(stored), draftOf(stored))).toEqual([]);
  });
});

describe("saving an entry", () => {
  it("writes a new access only when there is one", () => {
    const none = newEntry(
      { parentId: GROUP, sortKey: "a0", draft: emptyDraft() },
      context(),
    );
    expect(Object.hasOwn(none, "ssh")).toBe(false);
    const raw = newEntry(
      {
        parentId: GROUP,
        sortKey: "a0",
        draft: {
          ...emptyDraft(),
          ssh: access({ host: " web01 ", path: "/srv", hostKeys: [KEY_A] }),
        },
      },
      context(),
    );
    expect(raw.ssh).toEqual({
      host: "web01",
      port: 22,
      path: "/srv",
      hostKeys: [KEY_A],
    });
  });

  it("keeps unknown keys and host keys of the same target", () => {
    const base = {
      schema: 1,
      seq: 3,
      parentId: GROUP,
      title: "web01",
      ssh: { host: "Web01", port: 22, path: "", hostKeys: [KEY_A], later: 1 },
    };
    const draft = draftOf(ok(base));
    if (draft.ssh === null || draft.ssh === "invalid") throw new Error();
    draft.ssh.path = "/var/www";
    draft.ssh.host = "web01";
    const next = applyEntryEdit(base, draft, context());
    expect(next?.ssh).toEqual({
      host: "web01",
      port: 22,
      path: "/var/www",
      hostKeys: [KEY_A],
      later: 1,
    });
    expect(next?.seq).toBe(4);
    expect((next?.history as unknown[]).length).toBe(1);
  });

  it("drops the old target's host keys when host or port change, not new ones", () => {
    const base = {
      schema: 1,
      seq: 1,
      parentId: GROUP,
      ssh: { host: "web01", port: 22, path: "", hostKeys: [KEY_A, KEY_B] },
    };
    for (const change of [{ host: "web02" }, { port: 2222 }]) {
      const draft = draftOf(ok(base));
      if (draft.ssh === null || draft.ssh === "invalid") throw new Error();
      Object.assign(draft.ssh, change);
      const next = applyEntryEdit(base, draft, context());
      expect((next?.ssh as { hostKeys: string[] }).hostKeys).toEqual([]);
      // A key pasted for the new target in the same edit stays.
      draft.ssh.hostKeys = [KEY_A, KEY_C];
      const pasted = applyEntryEdit(base, draft, context());
      expect((pasted?.ssh as { hostKeys: string[] }).hostKeys).toEqual([KEY_C]);
    }
  });

  it("removes an access and leaves an unchanged invalid one alone", () => {
    const base = {
      schema: 1,
      seq: 1,
      parentId: GROUP,
      ssh: { host: "web01" },
    };
    const cleared = draftOf(ok(base));
    cleared.ssh = {
      host: "",
      port: 22,
      path: "",
      hostKeys: [],
      privateKey: "",
    };
    expect(applyEntryEdit(base, cleared, context())?.ssh).toBeNull();
    const untouched = draftOf(ok(base));
    expect(applyEntryEdit(base, untouched, context())).toBeUndefined();

    const invalid = { schema: 1, seq: 1, parentId: GROUP, ssh: "web01" };
    const draft = draftOf(ok(invalid));
    draft.title = "x";
    expect(applyEntryEdit(invalid, draft, context())?.ssh).toBe("web01");
    draft.ssh = access();
    expect(applyEntryEdit(invalid, draft, context())?.ssh).toEqual({
      host: "web01.example.org",
      port: 22,
      path: "",
      hostKeys: [],
    });
  });
});

describe("private keys", () => {
  const key = testKey("ed25519", { comment: "test" }).privateKey.trim();

  it("reads a valid key and refuses an access with an invalid one", () => {
    expect(parseSsh({ host: "web01", privateKey: key })).toMatchObject({
      privateKey: key,
    });
    expect(parseSsh({ host: "web01", privateKey: "nonsense" })).toBe("invalid");
    expect(parseSsh({ host: "web01", privateKey: 5 })).toBe("invalid");
  });

  it("checks the key when saving and keeps it without a host", () => {
    expect(sshProblems(access({ privateKey: "nonsense" }))).toEqual([
      "ssh_key_invalid",
    ]);
    expect(sshProblems(access({ privateKey: `\n${key}\n` }))).toEqual([]);
    // A key alone is no empty access: the host is missing.
    const keyOnly = access({ host: "", privateKey: key });
    expect(normalizeSsh(keyOnly)).not.toBeNull();
    expect(sshProblems(keyOnly)).toEqual(["ssh_host_missing"]);
    expect(normalizeSsh(access({ privateKey: ` ${key}` }))).toMatchObject({
      privateKey: key.trim(),
    });
  });

  it("stores the key, removes it when cleared and keeps it for a new host", () => {
    const base = {
      schema: 1,
      seq: 1,
      parentId: GROUP,
      ssh: { host: "web01", port: 22, path: "", hostKeys: [KEY_A] },
    };
    const draft = draftOf(ok(base));
    draft.ssh = access({ host: "web01", hostKeys: [KEY_A], privateKey: key });
    const withKey = applyEntryEdit(base, draft, context());
    expect(withKey?.ssh).toMatchObject({ privateKey: key, hostKeys: [KEY_A] });
    if (!withKey) return;
    const moved = draftOf(ok(withKey));
    moved.ssh = access({ host: "web02", hostKeys: [KEY_A], privateKey: key });
    expect(applyEntryEdit(withKey, moved, context())?.ssh).toMatchObject({
      host: "web02",
      hostKeys: [],
      privateKey: key,
    });
    const cleared = draftOf(ok(withKey));
    cleared.ssh = access({ host: "web01", hostKeys: [KEY_A] });
    expect(applyEntryEdit(withKey, cleared, context())?.ssh).not.toHaveProperty(
      "privateKey",
    );
  });
});

describe("authorizedKeysInstallCommand", () => {
  const line = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA it's me";

  function run(home: string): void {
    execFileSync("sh", ["-c", authorizedKeysInstallCommand(line)], {
      env: { HOME: home, PATH: process.env.PATH ?? "/usr/bin:/bin" },
    });
  }

  it("adds the line once, with a missing line end fixed and tight modes", () => {
    const home = mkdtempSync(join(tmpdir(), "keeman-ssh-"));
    run(home);
    const file = join(home, ".ssh", "authorized_keys");
    expect(readFileSync(file, "utf8")).toBe(`${line}\n`);
    expect(statSync(join(home, ".ssh")).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    run(home);
    expect(readFileSync(file, "utf8")).toBe(`${line}\n`);
    writeFileSync(file, "ssh-rsa AAAA other");
    run(home);
    expect(readFileSync(file, "utf8")).toBe(`ssh-rsa AAAA other\n${line}\n`);
  });

  it("quotes the line for the shell", () => {
    expect(authorizedKeysInstallCommand(line)).toContain(
      `'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA it'\\''s me'`,
    );
  });
});

describe("sshCommand", () => {
  it("builds a command line that a POSIX shell reads as meant", () => {
    expect(sshCommand(access(), "root")).toBe(
      "ssh -p 22 -- root@web01.example.org",
    );
    expect(sshCommand(access({ port: 2222 }), "")).toBe(
      "ssh -p 2222 -- web01.example.org",
    );
    expect(sshCommand(access({ path: "~" }), "root")).toBe(
      "ssh -p 22 -- root@web01.example.org",
    );
    expect(sshCommand(access({ path: "/var/www" }), "root")).toBe(
      `ssh -p 22 -t -- root@web01.example.org 'cd -- /var/www; exec "$SHELL" -l'`,
    );
    expect(sshCommand(access({ path: "~/my app" }), "deploy")).toBe(
      `ssh -p 22 -t -- deploy@web01.example.org 'cd -- ~/'\\''my app'\\''; exec "$SHELL" -l'`,
    );
    expect(sshCommand(access(), "a b'c")).toBe(
      `ssh -p 22 -- 'a b'\\''c@web01.example.org'`,
    );
    expect(sshCommand(access({ host: "2001:db8::1" }), "root")).toBe(
      "ssh -p 22 -- root@2001:db8::1",
    );
  });

  it("names the target for display", () => {
    expect(sshTarget(access({ port: 2222 }), "root")).toBe(
      "root@web01.example.org:2222",
    );
    expect(sshTarget(access({ host: "2001:db8::1" }), "")).toBe(
      "[2001:db8::1]:22",
    );
  });
});

describe("ssh:// URIs", () => {
  it("round-trips through KDBX", () => {
    for (const [value, uri] of [
      [access(), "ssh://web01.example.org:22"],
      [
        access({ path: "/var/www", port: 2222 }),
        "ssh://web01.example.org:2222/var/www",
      ],
      [access({ path: "~" }), "ssh://web01.example.org:22/~"],
      [access({ path: "~/a b" }), "ssh://web01.example.org:22/~/a%20b"],
      [access({ path: "/" }), "ssh://web01.example.org:22/"],
      [access({ host: "2001:db8::1" }), "ssh://[2001:db8::1]:22"],
      [access({ host: "bücher.example" }), "ssh://b%C3%BCcher.example:22"],
    ] as const) {
      expect(sshUri(value)).toBe(uri);
      expect(parseSshUri(uri)).toEqual({
        username: "",
        host: value.host,
        port: value.port,
        path: value.path,
      });
    }
    expect(sshUri(access({ path: "app" }))).toBe(
      "ssh://web01.example.org:22/~/app",
    );
  });

  it("reads other URIs and refuses what does not fit", () => {
    expect(parseSshUri("ssh://root@web01")).toEqual({
      username: "root",
      host: "web01",
      port: 22,
      path: "",
    });
    for (const text of [
      "https://web01",
      "ssh://web01:22?x=1",
      "ssh://web01#x",
      "ssh://web01:0",
      "ssh://-x:22",
      "ssh://web01/%E0%A4%A",
      "not a uri",
    ])
      expect(parseSshUri(text), text).toBeUndefined();
  });
});

describe("parseSshPaste", () => {
  it("splits user, host and port", () => {
    expect(parseSshPaste("root@web01.example.org:2222")).toEqual({
      username: "root",
      host: "web01.example.org",
      port: 2222,
    });
    expect(parseSshPaste(" root@web01 ")).toEqual({
      username: "root",
      host: "web01",
    });
    expect(parseSshPaste("web01:2200")).toEqual({ host: "web01", port: 2200 });
    expect(parseSshPaste("[2001:db8::1]:22")).toEqual({
      host: "2001:db8::1",
      port: 22,
    });
    expect(parseSshPaste("ssh://deploy@web01:2222/srv")).toEqual({
      username: "deploy",
      host: "web01",
      port: 2222,
      path: "/srv",
    });
    expect(parseSshPaste("ssh://web01")).toEqual({
      host: "web01",
      port: 22,
      path: "",
    });
  });

  it("leaves plain hosts and other text alone", () => {
    for (const text of [
      "web01",
      "2001:db8::1",
      "web01:99999",
      "a b@web01",
      "root@-x",
      "http://web01",
    ])
      expect(parseSshPaste(text), text).toBeUndefined();
  });
});

describe("hostKeysOfText", () => {
  it("keeps valid keys once, at most eight", () => {
    expect(hostKeysOfText(null)).toEqual([]);
    expect(
      hostKeysOfText(`${KEY_A}\r\nnot a key\n${KEY_A}\n ${KEY_B} `),
    ).toEqual([KEY_A, KEY_B]);
    const many = Array.from(
      { length: 10 },
      (_, i) => `ssh-ed25519 AAAA${"B".repeat(i)}`,
    );
    expect(hostKeysOfText(many.join("\n"))).toHaveLength(8);
  });
});
