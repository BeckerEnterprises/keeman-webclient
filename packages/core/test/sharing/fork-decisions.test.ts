import { describe, expect, it } from "vitest";
import { newAccount, PASSWORD, vault } from "../sync/devices";
import { owner, person, share, type Person } from "./people";

// A server that lets a second own device write on an older user_data (a
// fork with a higher seq) must not undo what this device decided: a
// comparison point, a verified or a removed contact.

const id = (p: Person) => p.account.userId ?? "";

async function trust(
  who: Pick<Person, "account" | "engine">,
  email: string,
): Promise<void> {
  await who.account.verifyContact(await who.engine.lookupUser(email));
}

async function otherDevice(someone: Person) {
  const device = newAccount(someone.server);
  await device.account.login(someone.email, PASSWORD);
  const engine = device.account.startSync();
  await engine.refresh();
  return { ...device, engine };
}

function later(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

/** A rotation the server hides from Bob: his chain is behind Carol's. */
async function hidden() {
  const alice = await owner();
  const { server, vaultId } = alice;
  const bob = await person(server, "bob@example.com");
  const carol = await person(server, "carol@example.com");
  await share(alice, bob, vaultId);
  await share(alice, carol, vaultId);
  await bob.engine.refresh();
  server.split(vaultId, [id(bob)]);
  await alice.engine.setMemberRole(vaultId, id(carol), "owner");
  await carol.engine.refresh();
  await trust(carol, bob.email);
  const review = await carol.engine.prepareRotation(vaultId);
  await carol.engine.runRotation(review, { remove: [], dropCorrupt: false });
  await bob.engine.refresh();
  return { server, bob, carol, vaultId };
}

describe("a forked user_data with a higher seq", () => {
  it("keeps the comparison point and writes it again", async () => {
    const { server, bob, carol, vaultId } = await hidden();
    const user = server.users.get(id(bob));
    if (!user) throw new Error("no user");
    const before = structuredClone(user.user_data);
    const beforeFresh = structuredClone(user.freshness);
    const code = vault(carol.engine, vaultId).roles.code?.display ?? "";
    const missing = await bob.engine.compareStateCode(vaultId, code);
    await bob.engine.confirmStateContradiction(vaultId, missing.entered);
    await bob.engine.refresh();
    expect(vault(bob.engine, vaultId).roles.status).toBe("rollback");

    // Bob's second device writes twice on the copy without the point.
    user.user_data = structuredClone(before);
    user.freshness = structuredClone(beforeFresh);
    const second = await otherDevice(bob);
    await second.account.setVaultOrder([vaultId]);
    await second.account.setVaultOrder([]);
    await bob.account.reloadUserData();
    await bob.engine.refresh();
    await bob.engine.refresh();

    const marks = await bob.marks.read(id(bob));
    expect(marks.vaults[vaultId]?.cp).toHaveLength(1);
    expect(vault(bob.engine, vaultId)).toMatchObject({ writable: false });
    expect(vault(bob.engine, vaultId).roles.status).toBe("rollback");
    // Written to user_data again, so the other devices have it too.
    expect(marks.vaults[vaultId]?.cp?.[0]?.[2]).toBeGreaterThan(0);
  });

  for (const kind of ["verify", "remove"] as const)
    it(`warns instead of undoing a contact this device ${kind === "verify" ? "verified" : "removed"}`, async () => {
      const a = await owner();
      const bob = await person(a.server, "bob@example.com");
      const d2 = await otherDevice(a);
      const user = a.server.users.get(id(a));
      if (!user) throw new Error("no user");
      if (kind === "remove") await trust(a, bob.email);
      const before = structuredClone(user.user_data);
      const beforeFresh = structuredClone(user.freshness);
      await later();
      if (kind === "verify") await trust(a, bob.email);
      else await a.account.removeContact(id(bob));
      user.user_data = structuredClone(before);
      user.freshness = structuredClone(beforeFresh);
      await d2.account.reloadUserData();
      await d2.account.setVaultOrder([a.vaultId]);
      await d2.account.setVaultOrder([]);
      await a.account.reloadUserData();
      expect(a.account.userDataRollback).toBe(true);
      // Not verified either way while the warning is open.
      expect((await a.engine.lookupUser(bob.email)).status).not.toBe(
        "verified",
      );
    });

  it("takes a later decision of another device", async () => {
    const a = await owner();
    const bob = await person(a.server, "bob@example.com");
    const d2 = await otherDevice(a);
    await trust(a, bob.email);
    await later();
    await a.account.removeContact(id(bob));
    // The other device sees the removal and verifies Bob again later.
    await d2.account.reloadUserData();
    await later();
    await trust(d2, bob.email);
    await a.account.reloadUserData();
    expect(a.account.userDataRollback).toBe(false);
    expect((await a.engine.lookupUser(bob.email)).status).toBe("verified");
  });
});
