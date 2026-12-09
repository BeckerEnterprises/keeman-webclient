import { describe, expect, it } from "vitest";
import { emptyDraft } from "../../src/model/entry";
import { manifestIds } from "../../src/model/manifest";
import { FakeServer } from "../account/fake-server";
import { rootOf, vault } from "./devices";
import {
  another,
  Clock,
  DAY,
  first,
  settle,
  snapshotVault,
  withhold,
} from "./freshness-devices";

// Two copies with the same counter (concurrent writers, or a server that
// lets a device write on an old state) are told apart by their content
// hash: in attestations, confirmations and the marks.

type Device = Awaited<ReturnType<typeof another>>;

async function requestOf(confirmer: Device): Promise<string> {
  const [request] = await confirmer.account.confirmationRequests();
  if (!request) throw new Error("expected one request");
  return request.requestId;
}

function titles(engine: Device["engine"], id: string): string[] {
  return [...vault(engine, id).entries.values()].map((e) => e.title).sort();
}

describe("user_data with the same seq", () => {
  it("a new device does not take a sibling of the strict copy for it", async () => {
    const a = await first();
    const userId = a.account.userId ?? "";
    const user = () => {
      const found = a.server.users.get(userId);
      if (!found) throw new Error("no user");
      return found;
    };
    const a2 = await another(a.server, a.clock);
    const base = structuredClone(user().user_data);
    // a turns strict mode on, a2 changes the language from the same base:
    // two copies with the same seq.
    await a.account.updateSettings({ requireConfirmation: true });
    await settle();
    const strict = structuredClone(user().user_data);
    const strictAttestation = structuredClone(user().freshness);
    user().user_data = structuredClone(base);
    await a2.account.updateSettings({ language: "en" });
    await settle();
    const sibling = structuredClone(user().user_data);
    user().user_data = { ...strict, revision: sibling.revision + 1 };
    // The device that wrote the sibling sees the strict copy as a fork.
    await a2.account.reloadUserData();
    await settle();
    expect(a2.account.userDataRollback).toBe(true);
    a2.account.lock();
    // a keeps attesting the strict copy for more than a week; the server
    // never shows it a2's attestation.
    user().freshness = strictAttestation;
    for (let day = 0; day < 4; day++) {
      a.clock.advance(2 * DAY);
      await a.engine.refresh();
      await a.account.reloadUserData();
      await settle();
    }
    expect(a.account.userDataRollback).toBe(false);
    const fresh = JSON.parse(
      Buffer.from(user().freshness?.statement ?? "", "base64url").toString(),
    ) as { time: string };
    expect(Date.parse(fresh.time)).toBeGreaterThan(a.clock.t - DAY);
    const canonical = user().user_data.revision;

    // The server gives a new device the sibling with a's fresh attestation
    // of the strict copy.
    user().user_data = { revision: canonical, data: sibling.data };
    const c = await another(a.server, a.clock);
    expect(c.account.userDataRollback).toBe(true);
    expect(vault(c.engine, a.vaultId)).toMatchObject({ writable: false });
    expect(vault(c.engine, a.vaultId).freshness).not.toBe("fresh");
    c.account.lock();

    // The strict copy itself: strict and waiting for a confirmation.
    user().user_data = { revision: canonical, data: strict.data };
    const d = await another(a.server, a.clock);
    expect(d.account.userDataRollback).toBe(false);
    expect(d.account.strictMode).toBe(true);
    expect(d.account.userDataStale).toBe(true);
  });
});

describe("manifest roots with the same seq", () => {
  async function scenario(withAttestations: boolean, serveSibling: boolean) {
    const a = await first(new FakeServer(), new Clock());
    if (!withAttestations) withhold(a.server);
    const id = a.vaultId;
    const a2 = await another(a.server, a.clock);
    await a2.account.requestConfirmation();
    await a.account.confirmRequest(await requestOf(a));
    await a2.account.checkConfirmation();
    const base = snapshotVault(a.server, id);
    // a and a2 each write one batch from the same base.
    await a.engine.createEntry(id, rootOf(a.engine, id), {
      ...emptyDraft(),
      title: "A",
    });
    const canonical = snapshotVault(a.server, id);
    a.server.vaults.set(id, structuredClone(base));
    await a2.engine.createEntry(id, rootOf(a2.engine, id), {
      ...emptyDraft(),
      title: "B",
    });
    const sibling = snapshotVault(a.server, id);
    a.server.vaults.set(id, structuredClone(canonical));
    await a.engine.refresh();
    await settle();
    // A new device, kept from loading the vault before a confirms it.
    let failing = true;
    a.server.loseResponses = (path) =>
      failing && path === `/v1/vaults/${id}/changes`;
    const c = await another(a.server, a.clock);
    await c.account.requestConfirmation();
    failing = false;
    await a.account.confirmRequest(await requestOf(a));
    const current = snapshotVault(a.server, id);
    if (serveSibling)
      a.server.vaults.set(id, {
        ...structuredClone(sibling),
        members: structuredClone(current.members),
        revision: Math.max(canonical.revision, sibling.revision) + 1,
      });
    await c.account.checkConfirmation();
    await settle();
    return { a, c, id };
  }

  it("the confirmed device takes the canonical root", async () => {
    const { c, id } = await scenario(false, false);
    expect(titles(c.engine, id)).toEqual(["A"]);
    expect(vault(c.engine, id)).toMatchObject({
      manifest: "verified",
      writable: true,
    });
  });

  it("a sibling root after the confirmation differs", async () => {
    const { c, id } = await scenario(false, true);
    expect(vault(c.engine, id)).toMatchObject({
      manifest: "mismatch",
      manifestIssues: [
        { id: manifestIds(id).root, type: "manifest", reason: "differs" },
      ],
      writable: false,
    });
  });

  it("with a2's attestation of its root, the fork shows on both devices", async () => {
    // The new device served the canonical root: it contradicts a2's
    // attestation.
    const { a, c, id } = await scenario(true, false);
    expect(vault(c.engine, id)).toMatchObject({
      manifest: "mismatch",
      writable: false,
    });
    // The donor saw a2's attestation too: it no longer takes its root as
    // verified and passes on no confirmation time for the vault.
    expect(vault(a.engine, id)).toMatchObject({
      manifest: "mismatch",
      writable: false,
    });
    const marks = await a.marks.read(a.account.userId ?? "");
    expect(a.engine.confirmationVaults(marks)).toContainEqual(
      expect.objectContaining({ vaultId: id, mh: null, at: null }),
    );
  });
});
