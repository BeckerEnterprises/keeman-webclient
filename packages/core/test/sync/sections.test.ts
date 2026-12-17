import { describe, expect, it } from "vitest";
import { emptyDraft } from "../../src/model/entry";
import type { SyncEngine } from "../../src/sync/engine";
import { SyncError } from "../../src/sync/errors";
import {
  entryRef,
  firstDevice,
  node,
  rootOf,
  secondDevice,
  stored,
  vault,
} from "./devices";

function draft(title: string) {
  return { ...emptyDraft(), title };
}

/** Titles of a group's entries in display order, with `[name]` per section. */
function listing(engine: SyncEngine, vaultId: string, groupId: string) {
  const view = vault(engine, vaultId);
  const group = node(engine, vaultId, groupId);
  const out: string[] = [];
  let section: string | undefined;
  for (const id of group.entries) {
    const entry = view.entries.get(id);
    if (!entry) continue;
    if (entry.section !== section) {
      section = entry.section;
      const name = group.sections.find((s) => s.id === section)?.name;
      out.push(`[${name ?? ""}]`);
    }
    out.push(entry.title);
  }
  return out;
}

function positions(engine: SyncEngine, vaultId: string, groupId: string) {
  const view = vault(engine, vaultId);
  return node(engine, vaultId, groupId).entries.map((id) => {
    const entry = view.entries.get(id);
    return `${String(entry?.position ?? 0)}:${entry?.title ?? ""}`;
  });
}

async function setup() {
  const a = await firstDevice();
  const root = rootOf(a.engine, a.vaultId);
  const group = (
    await a.engine.createGroup(a.vaultId, root, { name: "Smart Home" })
  ).id;
  const ids: Record<string, string> = {};
  for (const title of ["A", "B", "C", "D"])
    ids[title] = (
      await a.engine.createEntry(a.vaultId, group, draft(title))
    ).id;
  return { a, root, group, ids };
}

describe("manual order of entries", () => {
  it("numbers entries in creation order and inserts before another", async () => {
    const { a, group, ids } = await setup();
    expect(positions(a.engine, a.vaultId, group)).toEqual([
      "1:A",
      "2:B",
      "3:C",
      "4:D",
    ]);
    const before = stored(a.server, a.vaultId, ids.B ?? "").revision;
    await a.engine.move(a.vaultId, [entryRef(ids.D ?? "")], {
      vaultId: a.vaultId,
      groupId: group,
      section: null,
      beforeEntry: ids.B,
    });
    expect(positions(a.engine, a.vaultId, group)).toEqual([
      "1:A",
      "2:D",
      "3:B",
      "4:C",
    ]);
    // Only the moved entry was written, without a history snapshot.
    expect(stored(a.server, a.vaultId, ids.B ?? "").revision).toBe(before);
    expect(a.engine.entry(a.vaultId, ids.D ?? "")?.history).toEqual([]);
    const b = await secondDevice(a.server);
    expect(positions(b.engine, a.vaultId, group)).toEqual([
      "1:A",
      "2:D",
      "3:B",
      "4:C",
    ]);
  });

  it("moves one place up and down, also several in their order", async () => {
    const { a, group, ids } = await setup();
    await a.engine.reorderEntries(a.vaultId, [ids.C ?? ""], -1);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["A", "C", "B", "D"]);
    await a.engine.reorderEntries(a.vaultId, [ids.A ?? "", ids.C ?? ""], 1);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["B", "A", "C", "D"]);
    // Steps given at once each start from where the one before ended.
    await Promise.all([
      a.engine.reorderEntries(a.vaultId, [ids.D ?? ""], -1),
      a.engine.reorderEntries(a.vaultId, [ids.D ?? ""], -1),
    ]);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["B", "D", "A", "C"]);
    await a.engine.reorderEntries(a.vaultId, [ids.D ?? ""], 1);
    await a.engine.reorderEntries(a.vaultId, [ids.D ?? ""], 1);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["B", "A", "C", "D"]);
    // At the edges nothing happens.
    expect(
      (await a.engine.reorderEntries(a.vaultId, [ids.B ?? ""], -1)).notices,
    ).toEqual([]);
    expect(
      (await a.engine.reorderEntries(a.vaultId, [ids.D ?? ""], 1)).notices,
    ).toEqual([]);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["B", "A", "C", "D"]);
  });

  it("gives the whole section new keys when neighbour keys are equal", async () => {
    const { a, group, ids } = await setup();
    // Two devices add an entry at the same time: the same key at the end.
    const b = await secondDevice(a.server);
    const e = await a.engine.createEntry(a.vaultId, group, draft("E"));
    const f = await b.engine.createEntry(a.vaultId, group, draft("F"));
    await a.engine.refresh();
    // Equal keys: the title decides.
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
    ]);
    const revision = (id: string) => stored(a.server, a.vaultId, id).revision;
    const before = [revision(ids.B ?? ""), revision(f.id)];
    await a.engine.move(a.vaultId, [entryRef(ids.A ?? "")], {
      vaultId: a.vaultId,
      groupId: group,
      section: null,
      beforeEntry: f.id,
    });
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "B",
      "C",
      "D",
      "E",
      "A",
      "F",
    ]);
    // The section got new keys in its order.
    expect(revision(ids.B ?? "")).toBeGreaterThan(before[0] ?? 0);
    expect(revision(f.id)).toBeGreaterThan(before[1] ?? 0);
    await a.engine.reorderEntries(a.vaultId, [e.id], 1);
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "B",
      "C",
      "D",
      "A",
      "E",
      "F",
    ]);
  });
});

describe("sections", () => {
  it("groups entries under sections that move with their entries", async () => {
    const { a, group, ids } = await setup();
    const tasmota = await a.engine.createSection(a.vaultId, group, " Tasmota ");
    const ssh = await a.engine.createSection(a.vaultId, group, "");
    expect(node(a.engine, a.vaultId, group).sections).toEqual([
      { id: tasmota.id, name: "Tasmota" },
      { id: ssh.id, name: "" },
    ]);
    await a.engine.move(a.vaultId, [entryRef(ids.B ?? "")], {
      vaultId: a.vaultId,
      groupId: group,
      section: tasmota.id,
    });
    await a.engine.move(
      a.vaultId,
      [entryRef(ids.C ?? ""), entryRef(ids.D ?? "")],
      { vaultId: a.vaultId, groupId: group, section: ssh.id },
    );
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "[Tasmota]",
      "B",
      "[]",
      "C",
      "D",
    ]);
    expect(positions(a.engine, a.vaultId, group)).toEqual([
      "1:A",
      "2:B",
      "3:C",
      "4:D",
    ]);
    // A new entry starts at the end of the chosen section.
    await a.engine.createEntry(
      a.vaultId,
      group,
      draft("E"),
      undefined,
      tasmota.id,
    );
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "[Tasmota]",
      "B",
      "E",
      "[]",
      "C",
      "D",
    ]);
    // A section moves with its entries; only the group is written.
    const revision = stored(a.server, a.vaultId, ids.C ?? "").revision;
    await a.engine.moveSection(a.vaultId, group, ssh.id, -1);
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "[]",
      "C",
      "D",
      "[Tasmota]",
      "B",
      "E",
    ]);
    expect(stored(a.server, a.vaultId, ids.C ?? "").revision).toBe(revision);
    expect(
      (await a.engine.moveSection(a.vaultId, group, ssh.id, -1)).notices,
    ).toEqual([]);
    await a.engine.renameSection(a.vaultId, group, ssh.id, "SSH");
    const b = await secondDevice(a.server);
    expect(listing(b.engine, a.vaultId, group)).toEqual([
      "A",
      "[SSH]",
      "C",
      "D",
      "[Tasmota]",
      "B",
      "E",
    ]);
  });

  it("moves entries across a heading one place at a time", async () => {
    const { a, group, ids } = await setup();
    const one = await a.engine.createSection(a.vaultId, group, "Eins");
    await a.engine.move(
      a.vaultId,
      [entryRef(ids.C ?? ""), entryRef(ids.D ?? "")],
      { vaultId: a.vaultId, groupId: group, section: one.id },
    );
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "B",
      "[Eins]",
      "C",
      "D",
    ]);
    // Down past the heading: the start of the section.
    await a.engine.reorderEntries(a.vaultId, [ids.B ?? ""], 1);
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "[Eins]",
      "B",
      "C",
      "D",
    ]);
    // Up past the heading: the end of the part above.
    await a.engine.reorderEntries(a.vaultId, [ids.B ?? ""], -1);
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "B",
      "[Eins]",
      "C",
      "D",
    ]);
  });

  it("dissolves a section into the one above in one batch", async () => {
    const { a, group, ids } = await setup();
    const one = await a.engine.createSection(a.vaultId, group, "Eins");
    const two = await a.engine.createSection(a.vaultId, group, "Zwei");
    await a.engine.move(a.vaultId, [entryRef(ids.B ?? "")], {
      vaultId: a.vaultId,
      groupId: group,
      section: one.id,
    });
    await a.engine.move(
      a.vaultId,
      [entryRef(ids.C ?? ""), entryRef(ids.D ?? "")],
      { vaultId: a.vaultId, groupId: group, section: two.id },
    );
    const batches = () =>
      a.server.log.filter((r) => r.path.endsWith("/batch")).length;
    const before = batches();
    await a.engine.dissolveSection(a.vaultId, group, two.id);
    expect(batches()).toBe(before + 1);
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "A",
      "[Eins]",
      "B",
      "C",
      "D",
    ]);
    await a.engine.dissolveSection(a.vaultId, group, one.id);
    expect(listing(a.engine, a.vaultId, group)).toEqual(["A", "B", "C", "D"]);
    expect(node(a.engine, a.vaultId, group).sections).toEqual([]);
  });

  it("drops the section in another group, keeps it through the bin", async () => {
    const { a, root, group, ids } = await setup();
    const one = await a.engine.createSection(a.vaultId, group, "Eins");
    await a.engine.move(
      a.vaultId,
      [entryRef(ids.A ?? ""), entryRef(ids.B ?? "")],
      { vaultId: a.vaultId, groupId: group, section: one.id },
    );
    await a.engine.move(a.vaultId, [entryRef(ids.A ?? "")], {
      vaultId: a.vaultId,
      groupId: root,
    });
    await a.engine.move(a.vaultId, [entryRef(ids.A ?? "")], {
      vaultId: a.vaultId,
      groupId: group,
    });
    await a.engine.trash(a.vaultId, [entryRef(ids.B ?? "")], "Papierkorb");
    await a.engine.restore(a.vaultId, [entryRef(ids.B ?? "")]);
    // A came back without its section, B with it.
    expect(listing(a.engine, a.vaultId, group)).toEqual([
      "C",
      "D",
      "A",
      "[Eins]",
      "B",
    ]);
  });

  it("refuses unknown sections and entries of other groups as targets", async () => {
    const { a, root, group, ids } = await setup();
    const target = (extra: object) => ({
      vaultId: a.vaultId,
      groupId: group,
      ...extra,
    });
    const item = [entryRef(ids.A ?? "")];
    expect(
      a.engine.canMove(
        a.vaultId,
        item,
        target({ section: crypto.randomUUID() }),
      ),
    ).toEqual({ ok: false, reason: "target" });
    const other = await a.engine.createEntry(a.vaultId, root, draft("X"));
    expect(
      a.engine.canMove(
        a.vaultId,
        item,
        target({ section: null, beforeEntry: other.id }),
      ),
    ).toEqual({ ok: false, reason: "target" });
    await expect(
      a.engine.createSection(a.vaultId, group, "x".repeat(257)),
    ).rejects.toEqual(new SyncError("invalid_name"));
    await expect(
      a.engine.createEntry(
        a.vaultId,
        group,
        draft("Y"),
        undefined,
        crypto.randomUUID(),
      ),
    ).rejects.toEqual(new SyncError("invalid_target"));
  });
});
