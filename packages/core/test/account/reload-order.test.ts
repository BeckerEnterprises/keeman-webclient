import { describe, expect, it } from "vitest";
import { Account } from "../../src/account/account";
import { ApiClient } from "../../src/api/client";
import { inMemorySyncMarks, type SyncMarks } from "../../src/sync/marks";
import { FakeServer, fastWorker } from "./fake-server";

// Two `user_data_changed` events in a row start two reloads. A server that
// answers the first with a newer genuine copy and the second with an older
// one must not get the older copy installed last without a rollback.

const PASSWORD = "correct horse battery staple";
const EMAIL = "alice@example.com";

function newAccount(
  server: FakeServer,
  syncMarks: SyncMarks,
  fetch: typeof globalThis.fetch = server.fetch,
) {
  const api = new ApiClient({
    baseUrl: "http://localhost:18787",
    clientId: "test/1.0.0",
    fetch,
    sleep: () => Promise.resolve(),
  });
  return new Account({
    api,
    spawnWorker: fastWorker,
    device: { name: "Test · Node", client_type: "web" },
    syncMarks,
  });
}

async function ticks(count: number): Promise<void> {
  for (let i = 0; i < count; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("reloading user_data", () => {
  it("never installs an older copy after a newer one", async () => {
    const server = new FakeServer();
    server.invites.add("INVITE");
    const account = () => {
      const user = server.userByEmail(EMAIL);
      if (!user) throw new Error("no account");
      return user;
    };
    const marks = inMemorySyncMarks();
    // Every read of the marks takes a while, so overlapping reloads would
    // both check against the marks from before either raised them.
    const slowMarks: SyncMarks = {
      ...marks,
      read: async (userId) => {
        const read = await marks.read(userId);
        await ticks(5);
        return read;
      },
    };
    type Copy = { revision: number; data: string };
    type Attestation = { statement: string; signature: string } | undefined;
    const served: Array<{ copy: Copy; attestation: Attestation }> = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      const next = served.shift();
      if (
        next &&
        (init?.method ?? "GET") === "GET" &&
        url.pathname === "/v1/me"
      ) {
        const user = account();
        const { user_data, freshness } = user;
        user.user_data = { ...next.copy };
        user.freshness = next.attestation;
        try {
          return await server.fetch(input, init);
        } finally {
          user.user_data = user_data;
          user.freshness = freshness;
        }
      }
      if (next) served.unshift(next);
      return server.fetch(input, init);
    }) as typeof globalThis.fetch;

    const a = newAccount(server, slowMarks, fetch);
    const pending = await a.startRegistration({
      email: EMAIL,
      password: PASSWORD,
      inviteCode: "INVITE",
      language: "de",
    });
    await pending.submit();
    await ticks(20);
    // Another device writes two newer revisions.
    const b = newAccount(server, inMemorySyncMarks());
    await b.login(EMAIL, PASSWORD);
    await ticks(20);
    await b.updateSettings({ autoLockMinutes: 5 });
    await ticks(20);
    const user = account();
    const older = { ...user.user_data };
    const olderAttestation = user.freshness;
    await b.updateSettings({ autoLockMinutes: 10 });
    await ticks(20);
    const newer = { ...user.user_data };

    // The newer copy with the older genuine attestation first, then the
    // older copy.
    served.push(
      { copy: newer, attestation: olderAttestation },
      { copy: older, attestation: olderAttestation },
    );
    await Promise.all([
      a.reloadUserData(newer.revision),
      a.reloadUserData(older.revision),
    ]);
    expect(a.settings.autoLockMinutes).toBe(10);
    expect(a.userDataRollback).toBe(false);

    // Delivered later on its own, the older copy is a rollback.
    served.push({ copy: older, attestation: olderAttestation });
    await a.reloadUserData();
    expect(a.userDataRollback).toBe(true);
  });
});
