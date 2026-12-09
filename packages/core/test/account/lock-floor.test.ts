import { describe, expect, it } from "vitest";
import { Account } from "../../src/account/account";
import { ApiClient } from "../../src/api/client";
import { inMemorySyncMarks, type SyncMarks } from "../../src/sync/marks";
import { FakeServer, fastWorker } from "./fake-server";

// The lock and clipboard settings of a rolled back, unconfirmed or corrupt
// user_data never weaken what applied at its last confirmation here.

const PASSWORD = "correct horse battery staple";
const EMAIL = "alice@example.com";
const WEAK = {
  autoLockMinutes: 1440,
  lockOnHiddenMinutes: null,
  clipboardClearSeconds: null,
};
const STRICT = {
  autoLockMinutes: 1,
  lockOnHiddenMinutes: 0,
  clipboardClearSeconds: 5,
};

function newAccount(server: FakeServer, syncMarks: SyncMarks) {
  const api = new ApiClient({
    baseUrl: "http://localhost:18787",
    clientId: "test/1.0.0",
    fetch: server.fetch,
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

async function registered() {
  const server = new FakeServer();
  server.invites.add("INVITE");
  const account = newAccount(server, inMemorySyncMarks());
  const pending = await account.startRegistration({
    email: EMAIL,
    password: PASSWORD,
    inviteCode: "INVITE",
    language: "de",
  });
  await pending.submit();
  await ticks(20);
  const user = () => {
    const found = server.userByEmail(EMAIL);
    if (!found) throw new Error("no account");
    return found;
  };
  return { server, account, user };
}

describe("lock and clipboard floors", () => {
  it("keep the settings of the last confirmation against a rollback", async () => {
    const { account, user } = await registered();
    await account.updateSettings(WEAK);
    const weak = { ...user().user_data };
    await account.updateSettings(STRICT);
    expect(account.lockSettings).toEqual(STRICT);

    // The server plays back the copy with the weak settings.
    user().user_data = weak;
    await account.reloadUserData();
    expect(account.userDataRollback).toBe(true);
    expect(account.settings).toMatchObject(WEAK);
    expect(account.lockSettings).toEqual(STRICT);

    account.lock();
    await account.unlock(PASSWORD);
    expect(account.userDataRollback).toBe(true);
    expect(account.lockSettings).toEqual(STRICT);
  });

  it("keep them against a corrupt user_data", async () => {
    const { account, user } = await registered();
    await account.updateSettings(STRICT);
    const current = user().user_data;
    const flip = current.data.endsWith("A") ? "B" : "A";
    user().user_data = {
      revision: current.revision + 1,
      data: current.data.slice(0, -1) + flip,
    };
    await account.reloadUserData();
    expect(account.userDataState?.status).toBe("corrupt");
    expect(account.lockSettings).toEqual(STRICT);
  });

  it("apply the defaults as floors on a device without a confirmation", async () => {
    const { server, account, user } = await registered();
    await account.updateSettings(WEAK);
    const weak = { ...user().user_data };
    await account.updateSettings({ language: "en" });
    // A new device gets the older copy: a rollback against the attestation.
    user().user_data = weak;
    const other = newAccount(server, inMemorySyncMarks());
    await other.login(EMAIL, PASSWORD);
    expect(other.userDataRollback).toBe(true);
    expect(other.lockSettings).toEqual({
      autoLockMinutes: 15,
      lockOnHiddenMinutes: null,
      clipboardClearSeconds: 30,
    });
  });

  it("let an own change loosen them at once", async () => {
    const { account } = await registered();
    await account.updateSettings(STRICT);
    await account.updateSettings(WEAK);
    expect(account.lockSettings).toEqual(WEAK);
  });
});
