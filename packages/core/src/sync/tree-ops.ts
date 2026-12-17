/**
 * Plans for changes of the tree: moving, the recycle bin, permanent
 * deletion, repair and new groups. Each plan reads the current state when
 * it runs, so a repetition after a conflict decides again.
 */
import type { JsonObject } from "../crypto/bytes";
import { utf8Length } from "../model/history";
import { bucketOf, MANIFEST_SHARDS } from "../model/manifest";
import { keysAtEnd, keysForInsert, type Sibling } from "../model/sort-key";
import { isWithin, subtree, type TreeLayout } from "../model/tree";
import { tokenize } from "../placeholders/tokens";
import { own } from "../model/json";
import {
  applyObjectChange,
  editSections,
  inspectVaultMeta,
  newGroup,
  SECTION_NAME_MAX,
  sectionOrder,
  type IconRef,
  type Stamp,
  type VaultMeta,
} from "../model/vault";
import { SyncError } from "./errors";
import type { VaultState } from "./vault";
import type { VaultProjection } from "./views";
import { objectWritable, vaultWritable, type Intent } from "./writer";

export type ItemRef = { kind: "group" | "entry"; id: string };

/**
 * Where moved objects go. `before`: the sibling group to insert groups
 * before. For entries, `section` names the target section (`null`: none)
 * and `beforeEntry` the entry of that section to insert before (missing:
 * at its end). Without `section`, entries that stay in their group, go
 * into the recycle bin or come out of it keep their section; others lose
 * it. Both go to the end of their section then.
 */
export interface MoveTarget {
  vaultId: string;
  groupId: string;
  before?: string;
  section?: string | null;
  beforeEntry?: string;
}

export type MoveBlock = "root" | "bin" | "cycle" | "target" | "read_only";

export type MoveCheck = { ok: true } | { ok: false; reason: MoveBlock };

export interface DeletePlan {
  /** `trash`: into the recycle bin; `permanent`: tombstones after confirmation. */
  mode: "trash" | "permanent" | "blocked";
  reason?: "root" | "bin" | "read_only" | "mixed";
  groups: number;
  entries: number;
  /** The recycle bin is created by this deletion. */
  createsBin: boolean;
}

export type BinState = "usable" | "create" | "disabled" | "unusable";

export interface Ops {
  state: VaultState;
  projection: VaultProjection;
  collator: Intl.Collator;
  stamp: () => Stamp;
}

export const MAX_OPS = 500;
const MAX_BATCH_BYTES = 12 * 1024 * 1024;

export function layoutOf(ops: Ops): TreeLayout {
  return ops.projection.layoutOf(ops.state, ops.collator);
}

export function metaOf(state: VaultState): VaultMeta {
  const meta = state.meta;
  const inspected = meta && inspectVaultMeta(meta.raw, meta.id, state.id);
  if (inspected?.status !== "ok") throw new SyncError("read_only");
  return inspected.value;
}

/** A group that can take children: an existing group or the root. */
export function isGroupNode(ops: Ops, layout: TreeLayout, id: string): boolean {
  return (
    ops.projection.group(id) !== undefined ||
    (id === layout.rootId && !layout.missingRoot)
  );
}

function writable(state: VaultState, id: string): boolean {
  const object = state.objects.get(id);
  return object !== undefined && objectWritable(object);
}

/**
 * The groups below `parentId` whose keys place others, without the
 * recycle bin: it always comes last, whatever its key.
 */
function groupSiblings(
  ops: Ops,
  layout: TreeLayout,
  parentId: string,
  without: ReadonlySet<string>,
): Sibling[] {
  return (layout.children.get(parentId) ?? [])
    .filter((id) => !without.has(id) && id !== layout.binId)
    .map((id) => {
      const group = ops.projection.group(id);
      return { id, sortKey: group?.sortKey ?? "", name: group?.name ?? "" };
    });
}

/** The entries of one section of `parentId` (`undefined`: none), in order. */
function entrySiblings(
  ops: Ops,
  layout: TreeLayout,
  parentId: string,
  section: string | undefined,
  without: ReadonlySet<string>,
): Sibling[] {
  return (layout.entries.get(parentId) ?? [])
    .filter((id) => !without.has(id) && layout.entrySection.get(id) === section)
    .map((id) => {
      const entry = ops.projection.entry(id);
      return { id, sortKey: entry?.sortKey ?? "", name: entry?.title ?? "" };
    });
}

/** Whether `section` is a valid section of `groupId`. */
export function hasSection(
  layout: TreeLayout,
  groupId: string,
  section: string,
): boolean {
  return layout.sections.get(groupId)?.includes(section) ?? false;
}

function rekeyIntent(ops: Ops, id: string, sortKey: string): Intent {
  const object = ops.state.objects.get(id);
  if (!object || !objectWritable(object)) throw new SyncError("read_only");
  return {
    kind: "update",
    id,
    baseRaw: object.raw,
    baseRevision: object.revision,
    local: applyObjectChange(object.raw, { sortKey }, ops.stamp()),
  };
}

interface Placement {
  keys: Map<string, string>;
  /** New `section` of entries whose section changes (`undefined`: none). */
  sections: Map<string, string | undefined>;
  rekey: Intent[];
}

/**
 * Sort keys for groups and entries placed into `to.groupId`, the new
 * sections of entries, plus re-keyed siblings.
 */
function placement(
  ops: Ops,
  layout: TreeLayout,
  to: MoveTarget,
  items: readonly ItemRef[],
): Placement {
  const parentId = to.groupId;
  const moved = new Set(items.map((i) => i.id));
  const groups = items.filter((i) => i.kind === "group");
  const entries = items.filter((i) => i.kind === "entry");
  const keys = new Map<string, string>();
  const sections = new Map<string, string | undefined>();
  const rekey: Intent[] = [];
  const insert = (
    siblings: Sibling[],
    before: string | undefined,
    list: readonly ItemRef[],
  ) => {
    let index =
      before === undefined ? -1 : siblings.findIndex((s) => s.id === before);
    if (index < 0) index = siblings.length;
    const insertion = keysForInsert(siblings, index, list.length);
    list.forEach((item, i) => keys.set(item.id, insertion.keys[i] ?? ""));
    for (const [id, sortKey] of insertion.rekey)
      rekey.push(rekeyIntent(ops, id, sortKey));
  };
  if (groups.length > 0)
    insert(groupSiblings(ops, layout, parentId, moved), to.before, groups);
  if (entries.length === 0) return { keys, sections, rekey };

  if (to.section !== undefined) {
    const section = to.section ?? undefined;
    if (section !== undefined && !hasSection(layout, parentId, section))
      throw new SyncError("invalid_target");
    const siblings = entrySiblings(ops, layout, parentId, section, moved);
    insert(siblings, to.beforeEntry, entries);
    for (const item of entries) sections.set(item.id, section);
    return { keys, sections, rekey };
  }

  // Without a target section: keep or lose it, then the end of it.
  const intoTrash = parentId === layout.binId || layout.inTrash.has(parentId);
  const bySection = new Map<string | undefined, ItemRef[]>();
  for (const item of entries) {
    const stored = ops.projection.entry(item.id)?.section;
    const keep =
      layout.parent.get(item.id) === parentId ||
      intoTrash !== layout.inTrash.has(item.id);
    if (!keep && stored !== undefined) sections.set(item.id, undefined);
    const section =
      keep && stored !== undefined && hasSection(layout, parentId, stored)
        ? stored
        : undefined;
    bySection.set(section, [...(bySection.get(section) ?? []), item]);
  }
  for (const [section, list] of bySection) {
    const siblings = entrySiblings(ops, layout, parentId, section, moved);
    const ends = keysAtEnd(
      siblings.map((s) => s.sortKey),
      list.length,
    );
    list.forEach((item, i) => keys.set(item.id, ends[i] ?? ""));
  }
  return { keys, sections, rekey };
}

/** A real group as previous parent, never the stand-in root. */
function previousParent(
  ops: Ops,
  layout: TreeLayout,
  id: string,
): string | undefined {
  const parent = layout.parent.get(id);
  if (parent === undefined || !isGroupNode(ops, layout, parent))
    return undefined;
  return layout.inTrash.has(parent) || parent === layout.binId
    ? undefined
    : parent;
}

export interface Base {
  raw: JsonObject;
  revision: number;
}

export function basesOf(
  state: VaultState,
  items: readonly ItemRef[],
): Map<string, Base> {
  const bases = new Map<string, Base>();
  for (const item of items) {
    const object = state.objects.get(item.id);
    if (!object || object.type !== item.kind) throw new SyncError("not_found");
    bases.set(item.id, { raw: object.raw, revision: object.revision });
  }
  return bases;
}

// ------------------------------------------------------------ checks

export function checkMove(
  source: Ops,
  target: Ops,
  items: readonly ItemRef[],
  to: MoveTarget,
): MoveCheck {
  if (!vaultWritable(source.state) || !vaultWritable(target.state))
    return { ok: false, reason: "read_only" };
  const layout = layoutOf(source);
  const targetLayout = source === target ? layout : layoutOf(target);
  if (!isGroupNode(target, targetLayout, to.groupId))
    return { ok: false, reason: "target" };
  if (
    (typeof to.section === "string" &&
      !hasSection(targetLayout, to.groupId, to.section)) ||
    (to.beforeEntry !== undefined &&
      (to.section === undefined ||
        targetLayout.parent.get(to.beforeEntry) !== to.groupId))
  )
    return { ok: false, reason: "target" };
  const across = source !== target;
  if (
    across &&
    (targetLayout.inTrash.has(to.groupId) || to.groupId === targetLayout.binId)
  )
    return { ok: false, reason: "target" };
  for (const item of items) {
    if (item.kind === "group") {
      if (item.id === layout.rootId) return { ok: false, reason: "root" };
      if (across && item.id === layout.binId)
        return { ok: false, reason: "bin" };
      if (!across && isWithin(layout, to.groupId, item.id))
        return { ok: false, reason: "cycle" };
    }
    if (!writable(source.state, item.id))
      return { ok: false, reason: "read_only" };
    if (!across) continue;
    const { groups, entries } =
      item.kind === "group"
        ? subtree(layout, item.id)
        : { groups: [], entries: [item.id] };
    if (groups.some((id) => id === layout.binId))
      return { ok: false, reason: "bin" };
    for (const id of [...groups, ...entries])
      if (!writable(source.state, id))
        return { ok: false, reason: "read_only" };
  }
  return { ok: true };
}

export function binState(ops: Ops, layout: TreeLayout): BinState {
  const meta = metaOf(ops.state);
  if (!meta.recycleBinEnabled) return "disabled";
  const id = meta.recycleBinGroupId;
  if (id === null || id === layout.rootId) return "create";
  if (layout.binId === id)
    return writable(ops.state, id) ? "usable" : "unusable";
  return ops.state.corrupt.has(id) || ops.state.objects.has(id)
    ? "unusable"
    : "create";
}

function union(
  layout: TreeLayout,
  items: readonly ItemRef[],
): { groups: string[]; entries: string[] } {
  const groups = new Set<string>();
  const entries = new Set<string>();
  for (const item of items) {
    if (item.kind === "entry") {
      entries.add(item.id);
      continue;
    }
    const tree = subtree(layout, item.id);
    tree.groups.forEach((id) => groups.add(id));
    tree.entries.forEach((id) => entries.add(id));
  }
  return { groups: [...groups], entries: [...entries] };
}

/**
 * Entries whose `{REF}` stops working when `items` leave the vault:
 * references from other entries to moved ones and from moved
 * entries to the rest, in the current values.
 */
export function brokenReferences(ops: Ops, items: readonly ItemRef[]): number {
  const moved = new Set(union(layoutOf(ops), items).entries);
  let count = 0;
  for (const id of ops.state.objects.keys()) {
    const entry = ops.projection.entry(id);
    if (!entry) continue;
    const texts = [
      entry.title,
      entry.username,
      entry.password,
      entry.url,
      entry.notes,
      ...entry.fields.map((field) => field.value),
    ];
    const crosses = texts.some(
      (text) =>
        text.includes("{") &&
        tokenize(text).some(
          (token) =>
            token.kind === "ref" &&
            ops.projection.entry(token.id) !== undefined &&
            moved.has(token.id) !== moved.has(id),
        ),
    );
    if (crosses) count++;
  }
  return count;
}

export function deletePlan(ops: Ops, items: readonly ItemRef[]): DeletePlan {
  const layout = layoutOf(ops);
  const { groups, entries } = union(layout, items);
  const counts = {
    groups: groups.length,
    entries: entries.length,
    createsBin: false,
  };
  for (const item of items) {
    if (item.kind !== "group") continue;
    if (item.id === layout.rootId)
      return { mode: "blocked", reason: "root", ...counts };
    if (item.id === layout.binId || groups.includes(layout.binId ?? ""))
      return { mode: "blocked", reason: "bin", ...counts };
  }
  const trashed = items.filter((i) => layout.inTrash.has(i.id)).length;
  if (trashed > 0 && trashed < items.length)
    return { mode: "blocked", reason: "mixed", ...counts };
  const bin = binState(ops, layout);
  if (!vaultWritable(ops.state))
    return { mode: "blocked", reason: "read_only", ...counts };
  if (trashed === 0 && (bin === "usable" || bin === "create")) {
    if (!items.every((i) => writable(ops.state, i.id)))
      return { mode: "blocked", reason: "read_only", ...counts };
    return { mode: "trash", ...counts, createsBin: bin === "create" };
  }
  if (![...groups, ...entries].every((id) => writable(ops.state, id)))
    return { mode: "blocked", reason: "read_only", ...counts };
  return { mode: "permanent", ...counts };
}

// ------------------------------------------------------------ plans

/** Moves within one vault; in and out of the bin set `previousParentId`. */
export function planMove(
  ops: Ops,
  items: readonly ItemRef[],
  to: MoveTarget,
  bases: Map<string, Base>,
): Intent[] {
  const layout = layoutOf(ops);
  if (!isGroupNode(ops, layout, to.groupId))
    throw new SyncError("invalid_target");
  const { keys, sections, rekey } = placement(ops, layout, to, items);
  const intoTrash =
    to.groupId === layout.binId || layout.inTrash.has(to.groupId);
  const intents: Intent[] = [...rekey];
  for (const item of items) {
    const base = bases.get(item.id);
    if (!base) continue;
    const change: Record<string, unknown> = {
      parentId: to.groupId,
      sortKey: keys.get(item.id),
    };
    if (sections.has(item.id)) change.section = sections.get(item.id);
    const inTrash = layout.inTrash.has(item.id);
    if (intoTrash && !inTrash)
      change.previousParentId = previousParent(ops, layout, item.id);
    if (!intoTrash && inTrash) change.previousParentId = undefined;
    intents.push({
      kind: "update",
      id: item.id,
      baseRaw: base.raw,
      baseRevision: base.revision,
      local: applyObjectChange(base.raw, change, ops.stamp()),
    });
  }
  return intents;
}

/** Into the bin; creates it first when missing. */
export function planTrash(
  ops: Ops,
  items: readonly ItemRef[],
  bases: Map<string, Base>,
  newBin: { id: string; name: string },
): Intent[] {
  const layout = layoutOf(ops);
  const state = binState(ops, layout);
  if (state === "usable" && layout.binId !== undefined)
    return planMove(
      ops,
      items,
      { vaultId: ops.state.id, groupId: layout.binId },
      bases,
    );
  if (state !== "create" || layout.missingRoot)
    throw new SyncError("read_only");
  const meta = ops.state.meta;
  if (!meta) throw new SyncError("read_only");
  const stamp = ops.stamp();
  const [binKey = ""] = keysForInsert(
    groupSiblings(ops, layout, layout.rootId, new Set()),
    layout.children.get(layout.rootId)?.length ?? 0,
    1,
  ).keys;
  const intents: Intent[] = [
    {
      kind: "create",
      id: newBin.id,
      type: "group",
      content: newGroup(
        {
          name: newBin.name,
          parentId: layout.rootId,
          sortKey: binKey,
          icon: { type: "builtin", name: "trash-2" },
        },
        stamp,
      ),
    },
    {
      kind: "update",
      id: meta.id,
      baseRaw: meta.raw,
      baseRevision: meta.revision,
      local: applyObjectChange(
        meta.raw,
        { recycleBinGroupId: newBin.id },
        stamp,
      ),
    },
  ];
  const keys = keysAtEnd([], items.length);
  items.forEach((item, i) => {
    const base = bases.get(item.id);
    if (!base) return;
    intents.push({
      kind: "update",
      id: item.id,
      baseRaw: base.raw,
      baseRevision: base.revision,
      local: applyObjectChange(
        base.raw,
        {
          parentId: newBin.id,
          sortKey: keys[i],
          previousParentId: previousParent(ops, layout, item.id),
        },
        stamp,
      ),
    });
  });
  return intents;
}

/** Out of the bin to `previousParentId` or the root. */
export function planRestore(
  ops: Ops,
  items: readonly ItemRef[],
  bases: Map<string, Base>,
): Intent[] {
  const layout = layoutOf(ops);
  if (layout.missingRoot) throw new SyncError("read_only");
  const targets = new Map<string, ItemRef[]>();
  for (const item of items) {
    if (!layout.inTrash.has(item.id)) continue;
    const previous =
      item.kind === "group"
        ? ops.projection.group(item.id)?.previousParentId
        : ops.projection.entry(item.id)?.previousParentId;
    const target =
      previous !== undefined &&
      isGroupNode(ops, layout, previous) &&
      previous !== layout.binId &&
      !layout.inTrash.has(previous) &&
      !isWithin(layout, previous, item.id)
        ? previous
        : layout.rootId;
    targets.set(target, [...(targets.get(target) ?? []), item]);
  }
  const intents: Intent[] = [];
  for (const [target, list] of targets)
    intents.push(
      ...planMove(ops, list, { vaultId: ops.state.id, groupId: target }, bases),
    );
  return intents;
}

/** Tombstones bottom-up: entries first, then groups from the deepest level. */
export function destroyIntents(ops: Ops, items: readonly ItemRef[]): Intent[] {
  const layout = layoutOf(ops);
  for (const item of items)
    if (
      item.kind === "group" &&
      (item.id === layout.rootId || item.id === layout.binId)
    )
      throw new SyncError("invalid_target");
  const { groups, entries } = union(layout, items);
  if (groups.includes(layout.binId ?? ""))
    throw new SyncError("invalid_target");
  const ids = [
    ...entries,
    ...groups.sort(
      (a, b) => (layout.depth.get(b) ?? 0) - (layout.depth.get(a) ?? 0),
    ),
  ];
  return ids.map((id) => {
    const object = ops.state.objects.get(id);
    if (!object || !objectWritable(object)) throw new SyncError("read_only");
    return { kind: "delete", id, baseRevision: object.revision };
  });
}

/** Orphans and cycle heads below the root. */
export function repairIntents(ops: Ops): Intent[] {
  const layout = layoutOf(ops);
  if (layout.missingRoot) return [];
  const items: ItemRef[] = [];
  for (const id of layout.problems.keys()) {
    if (!writable(ops.state, id)) continue;
    if (ops.projection.group(id)) items.push({ kind: "group", id });
    else if (ops.projection.entry(id)) items.push({ kind: "entry", id });
  }
  return planMove(
    ops,
    items,
    { vaultId: ops.state.id, groupId: layout.rootId },
    basesOf(ops.state, items),
  );
}

/** A new root group for a vault whose root is missing. */
export function newRootIntents(ops: Ops, id: string, name: string): Intent[] {
  const layout = layoutOf(ops);
  const meta = ops.state.meta;
  if (!layout.missingRoot) return [];
  if (!meta || !objectWritable(meta)) throw new SyncError("read_only");
  const stamp = ops.stamp();
  return [
    {
      kind: "create",
      id,
      type: "group",
      content: newGroup({ name, parentId: null }, stamp),
    },
    {
      kind: "update",
      id: meta.id,
      baseRaw: meta.raw,
      baseRevision: meta.revision,
      local: applyObjectChange(meta.raw, { rootGroupId: id }, stamp),
    },
  ];
}

export interface GroupProps {
  name: string;
  icon?: IconRef | null;
  defaultEntryIcon?: IconRef | null;
  notes?: string;
}

export function planNewGroup(
  ops: Ops,
  id: string,
  parentId: string,
  props: GroupProps,
): Intent[] {
  const layout = layoutOf(ops);
  if (
    !isGroupNode(ops, layout, parentId) ||
    layout.inTrash.has(parentId) ||
    parentId === layout.binId
  )
    throw new SyncError("invalid_target");
  const { keys, rekey } = placement(
    ops,
    layout,
    { vaultId: ops.state.id, groupId: parentId },
    [{ kind: "group", id }],
  );
  return [
    ...rekey,
    {
      kind: "create",
      id,
      type: "group",
      content: newGroup(
        { ...props, parentId, sortKey: keys.get(id) ?? "" },
        ops.stamp(),
      ),
    },
  ];
}

// ------------------------------------------------------------ sections

/** Section names as entered: trimmed, at most 256 code points, may be empty. */
export function normalizeSectionName(text: string): string | undefined {
  const name = text.trim();
  return Array.from(name).length <= SECTION_NAME_MAX ? name : undefined;
}

/** The writable group outside the recycle bin that sections belong to. */
function sectionGroup(ops: Ops, layout: TreeLayout, groupId: string) {
  const object = ops.state.objects.get(groupId);
  const group = ops.projection.group(groupId);
  if (
    !object ||
    !group ||
    !isGroupNode(ops, layout, groupId) ||
    groupId === layout.binId ||
    layout.inTrash.has(groupId)
  )
    throw new SyncError("invalid_target");
  if (!objectWritable(object)) throw new SyncError("read_only");
  return { object, group };
}

function sectionsIntent(
  ops: Ops,
  object: { raw: JsonObject; revision: number },
  id: string,
  sections: unknown[],
): Intent {
  return {
    kind: "update",
    id,
    baseRaw: object.raw,
    baseRevision: object.revision,
    local: applyObjectChange(object.raw, { sections }, ops.stamp()),
  };
}

/** A new section at the end of the group's sections. */
export function planNewSection(
  ops: Ops,
  groupId: string,
  id: string,
  name: string,
): Intent[] {
  const layout = layoutOf(ops);
  const { object, group } = sectionGroup(ops, layout, groupId);
  const [sortKey = ""] = keysAtEnd(
    group.sections.map((s) => s.sortKey),
    1,
  );
  const stored = own(object.raw, "sections");
  const list: unknown[] = Array.isArray(stored)
    ? [...(stored as unknown[])]
    : [];
  list.push({ id, name, sortKey });
  return [sectionsIntent(ops, object, groupId, list)];
}

export function planRenameSection(
  ops: Ops,
  groupId: string,
  id: string,
  name: string,
): Intent[] {
  const layout = layoutOf(ops);
  const { object, group } = sectionGroup(ops, layout, groupId);
  if (!group.sections.some((s) => s.id === id))
    throw new SyncError("not_found");
  const list = editSections(own(object.raw, "sections"), id, (item) => ({
    ...item,
    name,
  }));
  return [sectionsIntent(ops, object, groupId, list)];
}

/** One place up or down among the sections; `[]`: already at the edge. */
export function planMoveSection(
  ops: Ops,
  groupId: string,
  id: string,
  direction: -1 | 1,
): Intent[] {
  const layout = layoutOf(ops);
  const { object, group } = sectionGroup(ops, layout, groupId);
  const ordered = [...group.sections].sort(sectionOrder);
  const from = ordered.findIndex((s) => s.id === id);
  if (from < 0) throw new SyncError("not_found");
  const others = ordered.filter((s) => s.id !== id);
  const index = from + direction;
  if (index < 0 || index > others.length) return [];
  const insertion = keysForInsert(
    others.map((s) => ({ id: s.id, sortKey: s.sortKey, name: "" })),
    index,
    1,
  );
  let list: unknown[] = editSections(
    own(object.raw, "sections"),
    id,
    (item) => ({
      ...item,
      sortKey: insertion.keys[0] ?? "",
    }),
  );
  for (const [other, sortKey] of insertion.rekey)
    list = editSections(list, other, (item) => ({ ...item, sortKey }));
  return [sectionsIntent(ops, object, groupId, list)];
}

/**
 * Removes a section; its entries go, in their order, to the end of the
 * section above (or of the entries without a section), in one batch.
 */
export function planDissolveSection(
  ops: Ops,
  groupId: string,
  id: string,
): Intent[] {
  const layout = layoutOf(ops);
  const { object, group } = sectionGroup(ops, layout, groupId);
  const ordered = [...group.sections].sort(sectionOrder);
  const index = ordered.findIndex((s) => s.id === id);
  if (index < 0) throw new SyncError("not_found");
  const above = ordered[index - 1]?.id;
  const members = (layout.entries.get(groupId) ?? []).filter(
    (entry) => layout.entrySection.get(entry) === id,
  );
  const keys = keysAtEnd(
    entrySiblings(ops, layout, groupId, above, new Set(members)).map(
      (s) => s.sortKey,
    ),
    members.length,
  );
  const intents: Intent[] = members.map((entry, i) => {
    const current = ops.state.objects.get(entry);
    if (!current || !objectWritable(current)) throw new SyncError("read_only");
    return {
      kind: "update",
      id: entry,
      baseRaw: current.raw,
      baseRevision: current.revision,
      local: applyObjectChange(
        current.raw,
        { section: above, sortKey: keys[i] ?? "" },
        ops.stamp(),
      ),
    };
  });
  const list = editSections(own(object.raw, "sections"), id, () => undefined);
  return [sectionsIntent(ops, object, groupId, list), ...intents];
}

/**
 * Entries of one group one place up or down in its order: past a section
 * heading into the neighbouring section. `undefined`: already at the edge.
 */
export function reorderTarget(
  layout: TreeLayout,
  ids: readonly string[],
  direction: -1 | 1,
): { items: ItemRef[]; target: Omit<MoveTarget, "vaultId"> } | undefined {
  const groupId = layout.parent.get(ids[0] ?? "");
  if (
    groupId === undefined ||
    ids.some((id) => layout.parent.get(id) !== groupId)
  )
    throw new SyncError("invalid_target");
  type Slot =
    | { kind: "entry"; id: string; section: string | undefined }
    | { kind: "head"; section: string };
  const order = layout.entries.get(groupId) ?? [];
  const sections = layout.sections.get(groupId) ?? [];
  const inSection = (section: string | undefined): Slot[] =>
    order
      .filter((id) => layout.entrySection.get(id) === section)
      .map((id) => ({ kind: "entry", id, section }));
  const slots: Slot[] = [
    ...inSection(undefined),
    ...sections.flatMap((section): Slot[] => [
      { kind: "head", section },
      ...inSection(section),
    ]),
  ];
  const chosen = new Set(ids);
  const places = slots
    .map((slot, i) => (slot.kind === "entry" && chosen.has(slot.id) ? i : -1))
    .filter((i) => i >= 0);
  const items: ItemRef[] = places.map((i) => {
    const slot = slots[i];
    return { kind: "entry", id: slot?.kind === "entry" ? slot.id : "" };
  });
  const first = places[0] ?? -1;
  const last = places[places.length - 1] ?? -1;
  const next = (i: number) => {
    const slot = slots[i];
    return slot?.kind === "entry" && !chosen.has(slot.id) ? slot : undefined;
  };
  if (direction < 0) {
    const above = slots[first - 1];
    if (!above) return undefined;
    if (above.kind === "entry")
      return {
        items,
        target: {
          groupId,
          section: above.section ?? null,
          beforeEntry: above.id,
        },
      };
    // Above a heading: the end of the part before it.
    const before = sections[sections.indexOf(above.section) - 1];
    return { items, target: { groupId, section: before ?? null } };
  }
  const below = slots[last + 1];
  if (!below) return undefined;
  if (below.kind === "entry") {
    const after = next(last + 2);
    return {
      items,
      target: {
        groupId,
        section: below.section ?? null,
        beforeEntry:
          after && after.section === below.section ? after.id : undefined,
      },
    };
  }
  // Below a heading: the start of its section.
  const after = next(last + 2);
  return {
    items,
    target: {
      groupId,
      section: below.section,
      beforeEntry:
        after && after.section === below.section ? after.id : undefined,
    },
  };
}

/** Encrypted size of a plaintext of `bytes`: padding, envelope, Base64url, op. */
function encryptedSize(bytes: number): number {
  return Math.ceil(((bytes + 297) * 4) / 3) + 300;
}

/** What the manifest adds to a batch: the root and every touched shard. */
export interface ManifestCost {
  /** Encrypted size of shard `k` as it is now. */
  shard(k: number): number;
  root: number;
  /**
   * IDs may still change (a taken ID gets a new one), so the buckets are
   * not known yet: every batch keeps room for all shards.
   */
  allShards?: boolean;
}

/** About 100 bytes per listed object (ID, type and hash in JSON). */
const MANIFEST_ENTRY_BYTES = 100;

/** Manifest sizes from what the server delivered for this vault. */
export function manifestCost(state: VaultState): ManifestCost {
  const counts = new Array<number>(MANIFEST_SHARDS).fill(0);
  for (const served of state.served.values())
    counts[served.bucket] = (counts[served.bucket] ?? 0) + 1;
  return {
    shard: (k) => encryptedSize((counts[k] ?? 0) * MANIFEST_ENTRY_BYTES + 64),
    root: encryptedSize(MANIFEST_SHARDS * 60 + 64),
  };
}

/** For a vault whose state is not known yet (the KDBX import plans early). */
export const MANIFEST_RESERVE: ManifestCost = {
  shard: () => 48 * 1024,
  root: 8 * 1024,
  allShards: true,
};

/**
 * Splits intents into batches of at most 500 ops and about 12 MiB, the
 * root and the touched shards of the manifest included.
 */
export function chunks(
  intents: readonly Intent[],
  cost: ManifestCost = MANIFEST_RESERVE,
): Intent[][] {
  const result: Intent[][] = [];
  const all = Array.from({ length: MANIFEST_SHARDS }, (_, k) => k);
  const start = () => (cost.allShards ? new Set(all) : new Set<number>());
  const startBytes = () =>
    cost.allShards
      ? all.reduce((sum, k) => sum + cost.shard(k), cost.root)
      : cost.root;
  let current: Intent[] = [];
  let bytes = 0;
  let buckets = start();
  let manifest = startBytes();
  for (const intent of intents) {
    const content =
      intent.kind === "create"
        ? intent.content
        : intent.kind === "update"
          ? intent.local
          : undefined;
    const size =
      (content ? encryptedSize(utf8Length(JSON.stringify(content))) : 600) +
      MANIFEST_ENTRY_BYTES * 2;
    const bucket = bucketOf(intent.id);
    const newBucket = !buckets.has(bucket);
    const extra = newBucket ? cost.shard(bucket) : 0;
    const ops = current.length + 1 + buckets.size + (newBucket ? 1 : 0) + 1;
    if (
      current.length > 0 &&
      (ops > MAX_OPS || bytes + size + manifest + extra > MAX_BATCH_BYTES)
    ) {
      result.push(current);
      current = [];
      bytes = 0;
      buckets = start();
      manifest = startBytes();
    }
    if (!buckets.has(bucket)) {
      buckets.add(bucket);
      manifest += cost.shard(bucket);
    }
    current.push(intent);
    bytes += size;
  }
  if (current.length > 0) result.push(current);
  return result;
}

/** Sorted by manifest bucket, so a batch touches few shards. */
export function byBucket<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => bucketOf(a.id) - bucketOf(b.id));
}
