/**
 * High-water marks for the rollback detection: per vault
 * the highest revision and key version, the owners, the highest root
 * `seq` of the manifest, the checked head of the roles chain and the time
 * this device last confirmed the vault as current, per object the highest
 * `seq` (negative for a tombstone), per account revision and `seq` of
 * `user_data` with its confirmation, and a copy of the comparison points
 * of each vault. Only IDs, counters, hashes, state codes and times,
 * nothing secret.
 */
import * as v from "valibot";
import { UUID_PATTERN } from "../crypto/uuid";

export interface VaultMarks {
  rev: number;
  /**
   * Highest key version whose key this device held; a lower one from the
   * server is a rollback (a removed member might read what is written).
   */
  kv?: number;
  /**
   * Owners seen while this device held the current key; only their
   * pending keys are accepted without asking. Replaced, never merged.
   */
  ow?: string[];
  /**
   * Highest `seq` of the manifest root seen; a floor that no
   * acknowledgement lowers, so a root `seq` is never given out twice.
   */
  mf?: number;
  /**
   * `seq` and hash of the highest manifest root this device verified or
   * got from an own attestation or a confirmation: a root with the same
   * `seq` and another hash is never honest (every write raises it).
   */
  mh?: ContentPoint;
  /**
   * Version and hash of the newest roles statement checked on this device;
   * only "understood" at a roles warning lowers it.
   */
  rl?: [number, string];
  /**
   * When this device last confirmed the vault as current (Unix ms, device
   * clock); `0` = never. Missing on marks from before this field existed.
   */
  ft?: number;
  /**
   * The comparison points of the vault: version, state code and the
   * `user_data` `seq` they were last seen or written in (`0`: not yet).
   * Only acknowledging, a satisfied point or newer `user_data` that marks
   * the point as removed takes one away.
   */
  cp?: ComparisonMark[];
  /** Object ID → `seq`; negative: a tombstone with this `seq`. */
  obj: Record<string, number>;
}

export type ComparisonMark = [number, string, number];

/** A counter and the hash of the content that carried it. */
export type ContentPoint = [number, string];

export interface UserMarks {
  /** Revision and `seq` of `user_data`. */
  ud?: [number, number];
  /**
   * `seq` and content hash of the highest `user_data` seen: another copy
   * with the same `seq` is a fork.
   */
  uh?: ContentPoint;
  /** When this device last confirmed `user_data` (Unix ms); `0` = never. */
  uf?: number;
  /** The confirmation period in days that applied at `uf`. */
  fd?: number;
  /** Whether strict mode applied at `uf`. */
  fs?: boolean;
  /**
   * Contact decisions written on this device: per account `1` verified or
   * `0` removed, and when (Unix ms). A delivered user_data that undoes one
   * without a later decision is a fork, not a change of mind.
   */
  cd?: Record<string, ContactDecision>;
  /**
   * Auto-lock minutes, hidden-tab lock minutes and clipboard seconds that
   * applied at `uf` (`null`: off); the stricter of these and what user_data
   * says applies.
   */
  ls?: LockMarks;
  vaults: Record<string, VaultMarks>;
}

export type LockMarks = [number, number | null, number | null];

export type ContactDecision = [0 | 1, number];

/** At most this many contact decisions per account on the device. */
export const MARKS_MAX_DECISIONS = 256;

/** The later decision per contact, at most the limit (the latest kept). */
function unitedDecisions(
  a: Record<string, ContactDecision> | undefined,
  b: Record<string, ContactDecision> | undefined,
): Record<string, ContactDecision> | undefined {
  if (!a && !b) return undefined;
  const all = new Map<string, ContactDecision>();
  for (const [id, d] of [
    ...Object.entries(a ?? {}),
    ...Object.entries(b ?? {}),
  ]) {
    const known = all.get(id);
    if (!known || d[1] > known[1]) all.set(id, [d[0], d[1]]);
  }
  return Object.fromEntries(
    [...all.entries()]
      .sort((x, y) => x[1][1] - y[1][1])
      .slice(-MARKS_MAX_DECISIONS),
  );
}

/** Where the marks of all accounts on this device live (`keeman.syncSeen`). */
export interface SyncMarks {
  read(userId: string): Promise<UserMarks>;
  /** Raises every entry to at least these values; `false`: not persisted. */
  raise(userId: string, marks: UserMarks): Promise<boolean>;
  /** Replaces the marks of a vault ("understood"). */
  replaceVault(
    userId: string,
    vaultId: string,
    marks: VaultMarks,
  ): Promise<boolean>;
  replaceUserData(
    userId: string,
    ud: [number, number],
    uh: ContentPoint,
  ): Promise<boolean>;
  /** Replaces the owners of a vault. */
  rememberOwners(
    userId: string,
    vaultId: string,
    owners: readonly string[],
  ): Promise<boolean>;
  /** Replaces the roles floor of a vault; `undefined` removes it. */
  replaceRoles(
    userId: string,
    vaultId: string,
    rl: [number, string] | undefined,
  ): Promise<boolean>;
  /** Replaces the comparison points of a vault; `[]` removes them. */
  replaceComparisons(
    userId: string,
    vaultId: string,
    cp: readonly ComparisonMark[],
  ): Promise<boolean>;
  forgetVault(userId: string, vaultId: string): Promise<boolean>;
  forgetUser(userId: string): Promise<boolean>;
}

export function objectMark(seq: number, deleted: boolean): number {
  return deleted ? -seq : seq;
}

/** Order of marks: a tombstone ranks above the live object with the same `seq`. */
function rank(mark: number): number {
  return mark > 0 ? 2 * mark : -2 * mark + 1;
}

/** Whether an object or tombstone is older than the mark. */
export function isOlder(
  mark: number | undefined,
  seq: number,
  deleted: boolean,
): boolean {
  return mark !== undefined && rank(objectMark(seq, deleted)) < rank(mark);
}

export function higherMark(a: number | undefined, b: number): number {
  return a === undefined || rank(b) > rank(a) ? b : a;
}

/**
 * Stands for two different hashes at one counter: never the canonical
 * Base64url of 32 bytes (the last character carries two zero bits), so
 * every content with this counter contradicts it.
 */
export const CONFLICTING_HASH = "-".repeat(43);

/**
 * The higher of two points. At the same counter with another hash the own
 * devices saw two contents, a fork: the counter is then marked as such.
 */
export function higherPoint(
  a: ContentPoint | undefined,
  b: ContentPoint | undefined,
): ContentPoint | undefined {
  if (!a) return b ? [b[0], b[1]] : undefined;
  if (!b || b[0] < a[0]) return [a[0], a[1]];
  if (b[0] === a[0]) return [a[0], a[1] === b[1] ? a[1] : CONFLICTING_HASH];
  return [b[0], b[1]];
}

/**
 * Whether content with this counter and hash contradicts a point: same
 * counter, another hash.
 */
export function contradicts(
  points: readonly (ContentPoint | undefined)[],
  n: number,
  hash: string,
): boolean {
  return points.some((p) => p !== undefined && p[0] === n && p[1] !== hash);
}

export function isUserDataOlder(
  ud: [number, number] | undefined,
  revision: number,
  seq: number,
): boolean {
  return ud !== undefined && (revision < ud[0] || seq < ud[1]);
}

function emptyMarks(): UserMarks {
  return { vaults: {} };
}

/** The higher roles floor; at the same version the first one stays. */
function higherRoles(
  a: [number, string] | undefined,
  b: [number, string] | undefined,
): [number, string] | undefined {
  if (!a) return b ? [b[0], b[1]] : undefined;
  if (!b || b[0] <= a[0]) return [a[0], a[1]];
  return [b[0], b[1]];
}

/** Comparison points of both, each once with the higher `seq`. */
/** At most this many comparison points per vault on the device. */
export const MARKS_MAX_COMPARISONS = 64;

/**
 * At most the limit: points already written to user_data give way first,
 * the oldest of them first; unwritten ones stay, they exist nowhere else.
 */
function cappedComparisons(points: ComparisonMark[]): ComparisonMark[] {
  if (points.length <= MARKS_MAX_COMPARISONS) return points;
  const drop = new Set(
    points
      .filter((m) => m[2] > 0)
      .sort((x, y) => x[2] - y[2])
      .slice(0, points.length - MARKS_MAX_COMPARISONS),
  );
  return points.filter((m) => !drop.has(m)).slice(-MARKS_MAX_COMPARISONS);
}

function unitedComparisons(
  a: readonly ComparisonMark[] | undefined,
  b: readonly ComparisonMark[] | undefined,
): ComparisonMark[] | undefined {
  if (!a && !b) return undefined;
  const result: ComparisonMark[] = [];
  for (const [version, code, seq] of [...(a ?? []), ...(b ?? [])]) {
    const known = result.find((m) => m[0] === version && m[1] === code);
    if (known) known[2] = Math.max(known[2], seq);
    else result.push([version, code, seq]);
  }
  return cappedComparisons(result);
}

function maxDefined(
  a: number | undefined,
  b: number | undefined,
): number | undefined {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

/**
 * Per-entry maximum of two mark sets. Owners are not a maximum: those of
 * `a` win, so stored owners come before the ones in memory. The period
 * `fd` and strict mode `fs` go with the later `uf`, so they can also go
 * down; where the later one has none, the other's stays.
 */
export function mergeMarks(a: UserMarks, b: UserMarks): UserMarks {
  const result: UserMarks = { vaults: {} };
  if (a.ud || b.ud) {
    const [ar, as] = a.ud ?? [0, 0];
    const [br, bs] = b.ud ?? [0, 0];
    result.ud = [Math.max(ar, br), Math.max(as, bs)];
  }
  const uh = higherPoint(a.uh, b.uh);
  if (uh) result.uh = uh;
  const cd = unitedDecisions(a.cd, b.cd);
  if (cd) result.cd = cd;
  if (a.uf !== undefined || b.uf !== undefined) {
    const later = b.uf !== undefined && (a.uf === undefined || b.uf > a.uf);
    const source = later ? b : a;
    const other = later ? a : b;
    result.uf = source.uf;
    const fd = source.fd ?? other.fd;
    if (fd !== undefined) result.fd = fd;
    const fs = source.fs ?? other.fs;
    if (fs !== undefined) result.fs = fs;
    const ls = source.ls ?? other.ls;
    if (ls !== undefined) result.ls = [ls[0], ls[1], ls[2]];
  }
  for (const id of new Set([
    ...Object.keys(a.vaults),
    ...Object.keys(b.vaults),
  ])) {
    const left = a.vaults[id];
    const right = b.vaults[id];
    const obj: Record<string, number> = { ...left?.obj };
    for (const [objectId, mark] of Object.entries(right?.obj ?? {}))
      obj[objectId] = higherMark(obj[objectId], mark);
    const kv = Math.max(left?.kv ?? 0, right?.kv ?? 0);
    const ow = left?.ow ?? right?.ow;
    const mf = Math.max(left?.mf ?? 0, right?.mf ?? 0);
    const mh = higherPoint(left?.mh, right?.mh);
    const rl = higherRoles(left?.rl, right?.rl);
    const ft = maxDefined(left?.ft, right?.ft);
    const cp = unitedComparisons(left?.cp, right?.cp);
    result.vaults[id] = {
      rev: Math.max(left?.rev ?? 0, right?.rev ?? 0),
      ...(kv > 0 ? { kv } : {}),
      ...(ow ? { ow: [...ow] } : {}),
      ...(mf > 0 ? { mf } : {}),
      ...(mh ? { mh } : {}),
      ...(rl ? { rl } : {}),
      ...(ft !== undefined ? { ft } : {}),
      ...(cp?.length ? { cp } : {}),
      obj,
    };
  }
  return result;
}

function copy(marks: UserMarks): UserMarks {
  return mergeMarks(marks, emptyMarks());
}

/**
 * `marks` replacing `current`; the manifest floor and the confirmation time
 * never go down, and the roles floor and the comparison points only change
 * through `replaceRoles` and `replaceComparisons`.
 */
function replacing(
  current: VaultMarks | undefined,
  marks: VaultMarks,
): VaultMarks {
  const mf = Math.max(current?.mf ?? 0, marks.mf ?? 0);
  const mh = higherPoint(current?.mh, marks.mh);
  const rl = higherRoles(current?.rl, marks.rl);
  const ft = maxDefined(current?.ft, marks.ft);
  const cp = unitedComparisons(current?.cp, marks.cp);
  return copyVault({
    ...marks,
    ...(mf > 0 ? { mf } : {}),
    ...(mh ? { mh } : {}),
    ...(rl ? { rl } : {}),
    ...(ft !== undefined ? { ft } : {}),
    ...(cp?.length ? { cp } : {}),
  });
}

function copyVault(marks: VaultMarks): VaultMarks {
  return {
    rev: marks.rev,
    ...(marks.kv !== undefined ? { kv: marks.kv } : {}),
    ...(marks.ow !== undefined ? { ow: [...marks.ow] } : {}),
    ...(marks.mf !== undefined ? { mf: marks.mf } : {}),
    ...(marks.mh !== undefined ? { mh: [marks.mh[0], marks.mh[1]] } : {}),
    ...(marks.rl !== undefined ? { rl: [marks.rl[0], marks.rl[1]] } : {}),
    ...(marks.ft !== undefined ? { ft: marks.ft } : {}),
    ...(marks.cp !== undefined
      ? { cp: marks.cp.map((m): ComparisonMark => [m[0], m[1], m[2]]) }
      : {}),
    obj: { ...marks.obj },
  };
}

/**
 * A vault entry written before any sync: confirmed never, so that it is
 * not taken for marks from before confirmation times.
 */
function newVaultMarks(): VaultMarks {
  return { rev: 0, obj: {}, ft: 0 };
}

function withComparisons(
  marks: UserMarks,
  vaultId: string,
  cp: readonly ComparisonMark[],
): UserMarks {
  const next = copy(marks);
  const vault = { ...(next.vaults[vaultId] ?? newVaultMarks()) };
  if (cp.length > 0)
    vault.cp = cappedComparisons(
      cp.map((m): ComparisonMark => [m[0], m[1], m[2]]),
    );
  else Reflect.deleteProperty(vault, "cp");
  next.vaults[vaultId] = vault;
  return next;
}

function withRoles(
  marks: UserMarks,
  vaultId: string,
  rl: [number, string] | undefined,
): UserMarks {
  const next = copy(marks);
  const vault = { ...(next.vaults[vaultId] ?? newVaultMarks()) };
  if (rl) vault.rl = [rl[0], rl[1]];
  else Reflect.deleteProperty(vault, "rl");
  next.vaults[vaultId] = vault;
  return next;
}

function withOwners(
  marks: UserMarks,
  vaultId: string,
  owners: readonly string[],
): UserMarks {
  const next = copy(marks);
  next.vaults[vaultId] = {
    ...(next.vaults[vaultId] ?? newVaultMarks()),
    ow: [...owners],
  };
  return next;
}

/** Marks kept in memory only (tests, and the fallback without storage). */
export function inMemorySyncMarks(): SyncMarks {
  const users = new Map<string, UserMarks>();
  const get = (userId: string) => users.get(userId) ?? emptyMarks();
  return {
    read: (userId) => Promise.resolve(copy(get(userId))),
    raise: (userId, marks) => {
      users.set(userId, mergeMarks(get(userId), marks));
      return Promise.resolve(true);
    },
    replaceVault: (userId, vaultId, marks) => {
      const current = get(userId);
      current.vaults[vaultId] = replacing(current.vaults[vaultId], marks);
      users.set(userId, current);
      return Promise.resolve(true);
    },
    replaceUserData: (userId, ud, uh) => {
      const current = get(userId);
      current.ud = [ud[0], ud[1]];
      current.uh = [uh[0], uh[1]];
      // The delivered user_data counts as is: earlier decisions are moot.
      Reflect.deleteProperty(current, "cd");
      users.set(userId, current);
      return Promise.resolve(true);
    },
    rememberOwners: (userId, vaultId, owners) => {
      users.set(userId, withOwners(get(userId), vaultId, owners));
      return Promise.resolve(true);
    },
    replaceRoles: (userId, vaultId, rl) => {
      users.set(userId, withRoles(get(userId), vaultId, rl));
      return Promise.resolve(true);
    },
    replaceComparisons: (userId, vaultId, cp) => {
      users.set(userId, withComparisons(get(userId), vaultId, cp));
      return Promise.resolve(true);
    },
    forgetVault: (userId, vaultId) => {
      const current = get(userId);
      Reflect.deleteProperty(current.vaults, vaultId);
      users.set(userId, current);
      return Promise.resolve(true);
    },
    forgetUser: (userId) => {
      users.delete(userId);
      return Promise.resolve(true);
    },
  };
}

/** At most this many accounts and characters in storage. */
export const MARKS_MAX_ACCOUNTS = 20;
export const MARKS_MAX_CHARS = 2_000_000;

const Id = v.pipe(v.string(), v.regex(UUID_PATTERN));
const Counter = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const ObjectMark = v.pipe(
  v.number(),
  v.safeInteger(),
  v.check((n) => n !== 0),
);

const Minutes = v.pipe(Counter, v.maxValue(1440));
const Point = v.tuple([
  v.pipe(Counter, v.minValue(1)),
  v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/)),
]);
const UserFields = {
  ud: v.tuple([Counter, Counter]),
  uh: Point,
  cd: v.pipe(
    v.record(Id, v.tuple([v.picklist([0, 1] as const), Counter])),
    v.check((r) => Object.keys(r).length <= MARKS_MAX_DECISIONS),
  ),
  uf: Counter,
  fd: v.pipe(Counter, v.minValue(1), v.maxValue(90)),
  fs: v.boolean(),
  ls: v.tuple([
    v.pipe(Minutes, v.minValue(1)),
    v.nullable(Minutes),
    v.nullable(v.pipe(Counter, v.minValue(5), v.maxValue(600))),
  ]),
} as const;

const VaultSchema = v.object({
  rev: Counter,
  kv: v.optional(Counter),
  ow: v.optional(v.array(Id)),
  mf: v.optional(Counter),
  mh: v.optional(Point),
  rl: v.optional(
    v.tuple([
      v.pipe(Counter, v.minValue(1)),
      v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/)),
    ]),
  ),
  ft: v.optional(Counter),
  cp: v.optional(
    v.pipe(
      v.array(
        v.tuple([
          v.pipe(Counter, v.minValue(1)),
          v.pipe(v.string(), v.regex(/^[A-Z2-7]{25}[AEIMQUY4]$/)),
          Counter,
        ]),
      ),
      v.maxLength(MARKS_MAX_COMPARISONS),
    ),
  ),
  obj: v.record(Id, ObjectMark),
});

const StoredSchema = v.object({
  v: v.literal(1),
  users: v.record(Id, v.looseObject({ vaults: v.record(Id, v.unknown()) })),
});

/**
 * The valid parts of one account's stored marks: a broken value drops only
 * its field or its vault, not the marks of every account (the server could
 * otherwise plant one to wipe the rollback detection).
 */
function validUserMarks(stored: {
  vaults: Record<string, unknown>;
  [key: string]: unknown;
}): UserMarks {
  const marks: UserMarks = { vaults: {} };
  for (const key of ["ud", "uh", "cd", "uf", "fd", "fs", "ls"] as const) {
    if (stored[key] === undefined) continue;
    const field = v.safeParse(UserFields[key], stored[key]);
    if (field.success) Object.assign(marks, { [key]: field.output });
    // A broken confirmation time is "never", not marks from before
    // confirmation times; a broken strict floor stays strict.
    else if (key === "uf") marks.uf = 0;
    else if (key === "fs") marks.fs = true;
  }
  for (const [id, vault] of Object.entries(stored.vaults)) {
    const parsed = v.safeParse(VaultSchema, vault);
    if (parsed.success) marks.vaults[id] = parsed.output;
  }
  return marks;
}

export interface MarksStore {
  /** The stored text, or `null`. */
  load(): string | null;
  /** `false` if the text could not be stored (quota, private mode). */
  save(text: string): boolean;
  remove(): void;
}

/** Runs `task` exclusively across tabs (Web Locks in the app). */
export type MarksLock = <T>(task: () => T) => Promise<T>;

/**
 * Marks in a key-value store: read-modify-write under a lock, per-entry
 * maximum, most recently used accounts last, size limits. Invalid stored
 * data is discarded. If storing fails, the values stay in memory and the
 * methods report `false`.
 */
export function storedSyncMarks(store: MarksStore, lock: MarksLock): SyncMarks {
  const memory = inMemorySyncMarks();
  const loadAll = (): Map<string, UserMarks> => {
    const text = store.load();
    if (text === null) return new Map();
    try {
      const parsed = v.parse(StoredSchema, JSON.parse(text));
      return new Map(
        Object.entries(parsed.users).map(([id, marks]): [string, UserMarks] => [
          id,
          validUserMarks(marks),
        ]),
      );
    } catch {
      store.remove();
      return new Map();
    }
  };
  const saveAll = (users: Map<string, UserMarks>, current: string): boolean => {
    const entries = [...users.entries()].slice(-MARKS_MAX_ACCOUNTS);
    for (;;) {
      const text = JSON.stringify({ v: 1, users: Object.fromEntries(entries) });
      if (text.length <= MARKS_MAX_CHARS) return store.save(text);
      // Drop the least recently used other account first.
      const index = entries.findIndex(([id]) => id !== current);
      if (index < 0) return false;
      entries.splice(index, 1);
    }
  };
  const update = (
    userId: string,
    change: (marks: UserMarks | undefined) => UserMarks | undefined,
  ): Promise<boolean> =>
    lock(() => {
      const users = loadAll();
      const next = change(users.get(userId));
      users.delete(userId);
      if (next) users.set(userId, next);
      return saveAll(users, userId);
    });
  return {
    async read(userId) {
      const stored = await lock(() => loadAll().get(userId));
      return mergeMarks(stored ?? emptyMarks(), await memory.read(userId));
    },
    async raise(userId, marks) {
      await memory.raise(userId, marks);
      return update(userId, (current) =>
        mergeMarks(current ?? emptyMarks(), marks),
      );
    },
    async replaceVault(userId, vaultId, marks) {
      await memory.replaceVault(userId, vaultId, marks);
      return update(userId, (current) => {
        const next = copy(current ?? emptyMarks());
        next.vaults[vaultId] = replacing(next.vaults[vaultId], marks);
        return next;
      });
    },
    async replaceUserData(userId, ud, uh) {
      await memory.replaceUserData(userId, ud, uh);
      return update(userId, (current) => {
        const next: UserMarks = { ...copy(current ?? emptyMarks()), ud, uh };
        Reflect.deleteProperty(next, "cd");
        return next;
      });
    },
    async rememberOwners(userId, vaultId, owners) {
      await memory.rememberOwners(userId, vaultId, owners);
      return update(userId, (current) =>
        withOwners(current ?? emptyMarks(), vaultId, owners),
      );
    },
    async replaceRoles(userId, vaultId, rl) {
      await memory.replaceRoles(userId, vaultId, rl);
      return update(userId, (current) =>
        withRoles(current ?? emptyMarks(), vaultId, rl),
      );
    },
    async replaceComparisons(userId, vaultId, cp) {
      await memory.replaceComparisons(userId, vaultId, cp);
      return update(userId, (current) =>
        withComparisons(current ?? emptyMarks(), vaultId, cp),
      );
    },
    async forgetVault(userId, vaultId) {
      await memory.forgetVault(userId, vaultId);
      return update(userId, (current) => {
        const next = copy(current ?? emptyMarks());
        Reflect.deleteProperty(next.vaults, vaultId);
        return next;
      });
    },
    async forgetUser(userId) {
      await memory.forgetUser(userId);
      return update(userId, () => undefined);
    },
  };
}
