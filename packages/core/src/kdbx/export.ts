/**
 * The KDBX export model of a vault: the tree as shown, KeePass
 * icon indices, strings with protection, history oldest first, attachments
 * as shared binaries, an SSH key as an attachment with KeeAgent settings.
 * Corrupt objects and unreadable attachments are not exported but
 * reported. The worker writes the model; `verifyKdbxExport` compares it
 * with the file read back.
 */
import type { Entry, EntryContent } from "../model/entry";
import { KEEPASS_ICONS } from "../model/icons";
import { sshUri } from "../model/ssh";
import {
  normalizePrivateKey,
  privateKeyFileName,
  sshKeyInfo,
} from "../model/ssh-key";
import type { TreeLayout } from "../model/tree";
import {
  sectionOrder,
  type Group,
  type IconRef,
  type VaultMeta,
} from "../model/vault";
import { KEEAGENT_SETTINGS, keeAgentSettings } from "./keeagent";
import { keepassRefs } from "./refs";
import type {
  KdbxAttachmentRef,
  KdbxExportEntry,
  KdbxExportEntryState,
  KdbxExportGroup,
  KdbxExportModel,
  KdbxFile,
  KdbxGroupFile,
  KdbxString,
  KdbxTimes,
} from "./types";

const DEFAULT_ENTRY_ICON = 0;
const DEFAULT_GROUP_ICON = 48;
const STANDARD_KEYS = new Set([
  "Title",
  "UserName",
  "Password",
  "URL",
  "Notes",
  "otp",
  "ssh",
]);
const ICON_INDEX = new Map(KEEPASS_ICONS.map((name, index) => [name, index]));
// Not allowed in XML 1.0, including unpaired surrogates.
const XML_INVALID = new RegExp(
  [
    "[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]",
    "[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])",
    "(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]",
  ].join("|"),
  "g",
);

/**
 * Unpacked attachments one export holds in memory at most. Their sizes
 * come from the members who added them, so they need a bound of their own.
 */
export const KDBX_EXPORT_ATTACHMENT_BYTES = 1024 * 1024 * 1024;

export type KdbxExportItem =
  | {
      kind: "attachment_unreadable";
      path: readonly string[];
      title: string;
      name: string;
    }
  /** Over the server's limit, or beyond the total for one export. */
  | {
      kind: "attachment_too_large";
      path: readonly string[];
      title: string;
      name: string;
    }
  | {
      kind: "attachment_renamed";
      path: readonly string[];
      title: string;
      from: string;
      to: string;
    }
  | {
      kind: "field_renamed";
      path: readonly string[];
      title: string;
      from: string;
      to: string;
    }
  | {
      kind: "snapshots_skipped";
      path: readonly string[];
      title: string;
      count: number;
    }
  /** A missing or corrupt custom icon; `title` is `null` for a group. */
  | {
      kind: "custom_icon_missing";
      path: readonly string[];
      title: string | null;
    }
  /** An SSH access that breaks the rules, in the entry or a snapshot. */
  | { kind: "ssh_skipped"; path: readonly string[]; title: string };

export interface KdbxExportReport {
  groups: number;
  entries: number;
  /** Corrupt objects of the vault; not exported. */
  corrupt: number;
  /** Characters removed from unprotected strings (not allowed in XML). */
  removedCharacters: number;
  /** The root group was missing; a stand-in with a new UUID was written. */
  substituteRoot: boolean;
  items: KdbxExportItem[];
}

export interface KdbxExportSource {
  meta: VaultMeta;
  layout: TreeLayout;
  group(id: string): { value: Group; times: KdbxTimes } | undefined;
  entry(id: string): { value: Entry; times: KdbxTimes } | undefined;
  /** PNG bytes of a valid live custom icon. */
  icon(id: string): Uint8Array | undefined;
  corrupt: number;
  newId(): string;
}

/** An attachment the export needs; the engine downloads it. */
export interface KdbxExportAttachment {
  entryId: string;
  attachmentId: string;
  path: readonly string[];
  title: string;
  name: string;
  /** Made by the export itself (SSH key, KeeAgent settings): no download. */
  data?: Uint8Array;
}

/** Why an attachment is missing from the file. */
export type KdbxSkipped = "unreadable" | "too_large";

function hexOf(id: string): string {
  return id.replaceAll("-", "");
}

function iconIndex(ref: IconRef | null, fallback: number): number {
  return ref?.type === "builtin"
    ? (ICON_INDEX.get(ref.name) ?? fallback)
    : fallback;
}

/** Index and custom icon of a state or group. */
interface IconChoice {
  icon: number;
  customIcon: string | null;
  missing: boolean;
}

class ExportBuilder {
  readonly report: KdbxExportReport;
  /** Each custom icon once, in the order of first use. */
  readonly customIcons: { uuid: string; data: Uint8Array }[] = [];
  readonly #iconUuids = new Map<string, string | null>();
  /** Each attachment once; states refer to it by index. */
  readonly attachments: KdbxExportAttachment[] = [];
  readonly #attachmentIndex = new Map<string, number>();
  /** Inline attachments by content, each once. */
  readonly #inlineIndex = new Map<string, number>();
  readonly #source: KdbxExportSource;

  constructor(source: KdbxExportSource) {
    this.#source = source;
    this.report = {
      groups: 0,
      entries: 0,
      corrupt: source.corrupt,
      removedCharacters: 0,
      substituteRoot: source.layout.missingRoot,
      items: [],
    };
  }

  /** A custom reference becomes the default index plus the icon's UUID. */
  #icon(ref: IconRef | null, fallback: number): IconChoice {
    if (ref?.type !== "custom")
      return {
        icon: iconIndex(ref, fallback),
        customIcon: null,
        missing: false,
      };
    let uuid = this.#iconUuids.get(ref.id);
    if (uuid === undefined) {
      const data = this.#source.icon(ref.id);
      uuid = data === undefined ? null : hexOf(ref.id);
      if (uuid !== null && data !== undefined)
        this.customIcons.push({ uuid, data });
      this.#iconUuids.set(ref.id, uuid);
    }
    return { icon: fallback, customIcon: uuid, missing: uuid === null };
  }

  /** Unprotected text: line breaks as LF, characters XML forbids removed. */
  text(value: string): string {
    const lines = value.replace(/\r\n?/g, "\n");
    return lines.replace(XML_INVALID, () => {
      this.report.removedCharacters++;
      return "";
    });
  }

  #string(key: string, value: string, isProtected: boolean): KdbxString {
    const refs = keepassRefs(value);
    return {
      key: this.text(key),
      value: isProtected ? refs : this.text(refs),
      protected: isProtected,
    };
  }

  /** A name not used yet in this state; a renaming is reported. */
  #unique(
    from: string,
    used: Set<string>,
    entry: { path: readonly string[]; title: string },
  ): string {
    const base = this.text(from);
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base} (${String(n)})`;
    if (name !== base)
      this.report.items.push({
        kind: "attachment_renamed",
        path: entry.path,
        title: entry.title,
        from,
        to: name,
      });
    used.add(name);
    return name;
  }

  /** Content the export makes itself, once per content. */
  #inline(
    name: string,
    data: Uint8Array,
    key: string,
    entry: { id: string; path: readonly string[]; title: string },
  ): KdbxAttachmentRef {
    let index = this.#inlineIndex.get(key);
    if (index === undefined) {
      index = this.attachments.length;
      this.attachments.push({
        entryId: entry.id,
        attachmentId: "",
        path: entry.path,
        title: entry.title,
        name,
        data,
      });
      this.#inlineIndex.set(key, index);
    }
    return { name, binary: index };
  }

  /**
   * The private key of an SSH access as KeePassXC keeps it: the key text
   * as `id_<type>` and `KeeAgent.settings` naming it.
   */
  #sshKey(
    content: EntryContent,
    used: Set<string>,
    entry: { id: string; path: readonly string[]; title: string },
  ): KdbxAttachmentRef[] {
    const ssh = content.ssh;
    if (ssh === null || ssh === "invalid" || ssh.privateKey === "") return [];
    const info = sshKeyInfo(ssh.privateKey);
    if (!info) return [];
    const text = `${normalizePrivateKey(ssh.privateKey)}\n`;
    const keyName = this.#unique(privateKeyFileName(info.type), used, entry);
    const settingsName = this.#unique(KEEAGENT_SETTINGS, used, entry);
    return [
      this.#inline(
        keyName,
        new TextEncoder().encode(text),
        `key\0${keyName}\0${text}`,
        entry,
      ),
      this.#inline(
        settingsName,
        keeAgentSettings(keyName),
        `agent\0${settingsName}\0${keyName}`,
        entry,
      ),
    ];
  }

  /** Attachment names are unique per state in KDBX. */
  #attachments(
    content: EntryContent,
    entry: { id: string; path: readonly string[]; title: string },
  ): KdbxAttachmentRef[] {
    const used = new Set<string>();
    const refs = content.attachments.map((info) => {
      let index = this.#attachmentIndex.get(info.id);
      if (index === undefined) {
        index = this.attachments.length;
        this.attachments.push({
          entryId: entry.id,
          attachmentId: info.id,
          path: entry.path,
          title: entry.title,
          name: info.name,
        });
        this.#attachmentIndex.set(info.id, index);
      }
      const base = this.text(info.name);
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base} (${String(n)})`;
      if (name !== base)
        this.report.items.push({
          kind: "attachment_renamed",
          path: entry.path,
          title: entry.title,
          from: info.name,
          to: name,
        });
      used.add(name);
      return { name, binary: index };
    });
    return [...refs, ...this.#sshKey(content, used, entry)];
  }

  #state(
    content: EntryContent,
    defaultIcon: IconRef | null,
    times: KdbxTimes,
    rename: (from: string, to: string) => void,
    entry: { id: string; path: readonly string[]; title: string },
    onMissingIcon: () => void,
    onInvalidSsh: () => void,
  ): KdbxExportEntryState {
    const strings = [
      this.#string("Title", content.title, false),
      this.#string("UserName", content.username, false),
      this.#string("Password", content.password, true),
      this.#string("URL", content.url, false),
      this.#string("Notes", content.notes, false),
    ];
    if (content.otp !== null)
      strings.push(this.#string("otp", content.otp, true));
    const ssh = content.ssh;
    if (ssh === "invalid") onInvalidSsh();
    else if (ssh !== null)
      strings.push(this.#string("ssh", sshUri(ssh), false));
    const used = new Set(STANDARD_KEYS);
    for (const field of content.fields) {
      const key = this.text(field.name);
      let name = key;
      for (let n = 2; name.trim() === "" || used.has(name); n++)
        name = `${key} (${String(n)})`;
      if (name !== key) rename(field.name, name);
      used.add(name);
      strings.push(this.#string(name, field.value, field.protected));
    }
    const choice = this.#icon(content.icon ?? defaultIcon, DEFAULT_ENTRY_ICON);
    if (choice.missing) onMissingIcon();
    return {
      uuid: "",
      icon: choice.icon,
      customIcon: choice.customIcon,
      strings,
      // KeePass splits tags at `,`, `;` and tabs and drops empty ones.
      tags: content.tags
        .map((tag) =>
          this.text(tag)
            .replace(/[,;\t]/g, "_")
            .trim(),
        )
        .filter((tag) => tag !== ""),
      times: { ...times, expires: content.expires },
      attachments: this.#attachments(content, entry),
      sshHostKeys:
        ssh !== null && ssh !== "invalid" && ssh.hostKeys.length > 0
          ? ssh.hostKeys.join("\n")
          : null,
    };
  }

  #entry(
    id: string,
    path: readonly string[],
    defaultIcon: IconRef | null,
  ): KdbxExportEntry | undefined {
    const item = this.#source.entry(id);
    if (item === undefined) return undefined;
    const { value, times } = item;
    const renames = new Map<string, string>();
    const rename = (from: string, to: string) => renames.set(from, to);
    const uuid = hexOf(id);
    const owner = { id, path, title: value.title };
    // An object, so the check below sees what the callback sets.
    const icon = { missing: false, invalidSsh: false };
    const onMissingIcon = () => {
      icon.missing = true;
    };
    const onInvalidSsh = () => {
      icon.invalidSsh = true;
    };
    const readable = value.history.filter((snapshot) => !snapshot.unreadable);
    const history = readable
      .slice()
      .reverse()
      .map((snapshot) => ({
        ...this.#state(
          snapshot,
          defaultIcon,
          {
            created: times.created,
            modified: snapshot.modified ?? null,
            expires: null,
          },
          rename,
          owner,
          onMissingIcon,
          onInvalidSsh,
        ),
        uuid,
      }));
    const current = this.#state(
      value,
      defaultIcon,
      times,
      rename,
      owner,
      onMissingIcon,
      onInvalidSsh,
    );
    const title = value.title;
    if (icon.missing)
      this.report.items.push({ kind: "custom_icon_missing", path, title });
    if (icon.invalidSsh)
      this.report.items.push({ kind: "ssh_skipped", path, title });
    for (const [from, to] of renames)
      this.report.items.push({ kind: "field_renamed", path, title, from, to });
    const skipped = value.history.length - readable.length;
    if (skipped > 0)
      this.report.items.push({
        kind: "snapshots_skipped",
        path,
        title,
        count: skipped,
      });
    this.report.entries++;
    const section = this.#source.layout.entrySection.get(id) ?? null;
    return { ...current, uuid, history, section };
  }

  group(
    id: string,
    path: readonly string[],
    inherited: IconRef | null,
  ): KdbxExportGroup {
    const { layout } = this.#source;
    const item = this.#source.group(id);
    const isRoot = id === layout.rootId;
    const group = item?.value;
    const defaultIcon = group?.defaultEntryIcon ?? inherited;
    const groups: KdbxExportGroup[] = [];
    for (const child of layout.children.get(id) ?? []) {
      const name = this.#source.group(child)?.value.name ?? "";
      groups.push(this.group(child, [...path, name], defaultIcon));
      this.report.groups++;
    }
    const entries: KdbxExportEntry[] = [];
    for (const child of layout.entries.get(id) ?? []) {
      const entry = this.#entry(child, path, defaultIcon);
      if (entry !== undefined) entries.push(entry);
    }
    const missing = isRoot && layout.missingRoot;
    const sections = [...(group?.sections ?? [])].sort(sectionOrder);
    const choice = this.#icon(group?.icon ?? null, DEFAULT_GROUP_ICON);
    if (choice.missing)
      this.report.items.push({
        kind: "custom_icon_missing",
        path,
        title: null,
      });
    return {
      uuid: missing ? hexOf(this.#source.newId()) : hexOf(id),
      name: this.text(missing ? this.#source.meta.name : (group?.name ?? "")),
      notes: this.text(group?.notes ?? ""),
      icon: choice.icon,
      customIcon: choice.customIcon,
      times: item?.times ?? { created: null, modified: null, expires: null },
      sections:
        sections.length === 0
          ? null
          : JSON.stringify(sections.map(({ id, name }) => ({ id, name }))),
      groups,
      entries,
    };
  }
}

/**
 * The export model of a vault and its report; `binaries` stays
 * empty until [`attachKdbxBinaries`] adds the downloaded attachments.
 */
export function buildKdbxExport(source: KdbxExportSource): {
  model: KdbxExportModel;
  report: KdbxExportReport;
  attachments: KdbxExportAttachment[];
} {
  const builder = new ExportBuilder(source);
  const { meta, layout } = source;
  const root = builder.group(layout.rootId, [], null);
  return {
    model: {
      meta: {
        name: builder.text(meta.name),
        description: builder.text(meta.description),
        color: meta.color,
        historyMaxItems: meta.historyMaxItems,
        recycleBinEnabled: meta.recycleBinEnabled,
        recycleBinUuid: layout.binId === undefined ? null : hexOf(layout.binId),
      },
      root,
      binaries: [],
      customIcons: builder.customIcons,
    },
    report: builder.report,
    attachments: builder.attachments,
  };
}

function remapStates(
  group: KdbxExportGroup,
  map: (refs: KdbxAttachmentRef[]) => KdbxAttachmentRef[],
): void {
  for (const entry of group.entries) {
    entry.attachments = map(entry.attachments);
    for (const state of entry.history)
      state.attachments = map(state.attachments);
  }
  for (const child of group.groups) remapStates(child, map);
}

/**
 * Puts the downloaded attachments into the model, in the order of
 * `attachments`; one that could not be read (`undefined`) is left out of
 * every state and reported.
 */
export function attachKdbxBinaries(
  model: KdbxExportModel,
  report: KdbxExportReport,
  attachments: readonly KdbxExportAttachment[],
  files: readonly (Uint8Array | KdbxSkipped | undefined)[],
): void {
  const target = new Map<number, number>();
  attachments.forEach((attachment, index) => {
    const file = files[index];
    if (!(file instanceof Uint8Array)) {
      report.items.push({
        kind:
          file === "too_large"
            ? "attachment_too_large"
            : "attachment_unreadable",
        path: attachment.path,
        title: attachment.title,
        name: attachment.name,
      });
      return;
    }
    target.set(index, model.binaries.length);
    model.binaries.push(file);
  });
  remapStates(model.root, (refs) =>
    refs.flatMap((ref) => {
      const binary = target.get(ref.binary);
      return binary === undefined ? [] : [{ name: ref.name, binary }];
    }),
  );
}

function seconds(iso: string | null): string | null {
  return iso === null ? null : iso.slice(0, 19);
}

function sameTimes(model: KdbxTimes, file: KdbxTimes): boolean {
  return (["created", "modified", "expires"] as const).every(
    (key) => model[key] === null || seconds(model[key]) === seconds(file[key]),
  );
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined) {
  return (
    a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every((byte, i) => byte === b[i])
  );
}

/** Two binary pools; the file may order and merge them differently. */
interface Pools {
  model: readonly Uint8Array[];
  file: readonly Uint8Array[];
}

function sameAttachments(
  model: readonly KdbxAttachmentRef[],
  file: readonly KdbxAttachmentRef[],
  pools: Pools,
): boolean {
  const byName = new Map(file.map((ref) => [ref.name, ref.binary]));
  return (
    model.length === file.length &&
    model.every((ref) => {
      const other = byName.get(ref.name);
      return (
        other !== undefined &&
        sameBytes(pools.model[ref.binary], pools.file[other])
      );
    })
  );
}

/**
 * Strings for the comparison. The file marks an empty value as protected
 * too, but kdbxweb reads one back as plain text: protection counts only
 * where there is a value.
 */
function comparable(strings: readonly KdbxString[]): string {
  return JSON.stringify(
    strings.map((s) => [s.key, s.value, s.protected && s.value !== ""]),
  );
}

function sameState(
  model: KdbxExportEntryState,
  file: {
    uuid: string;
    icon: number | null;
    customIcon: string | null;
    strings: KdbxString[];
    tags: string[];
    times: KdbxTimes;
    attachments: KdbxAttachmentRef[];
    sshHostKeys: string | null;
  },
  pools: Pools,
): boolean {
  return (
    model.uuid === file.uuid &&
    model.icon === file.icon &&
    model.customIcon === file.customIcon &&
    comparable(model.strings) === comparable(file.strings) &&
    JSON.stringify(model.tags) === JSON.stringify(file.tags) &&
    sameTimes(model.times, file.times) &&
    sameAttachments(model.attachments, file.attachments, pools) &&
    model.sshHostKeys === file.sshHostKeys
  );
}

function sameGroup(
  model: KdbxExportGroup,
  file: KdbxGroupFile,
  pools: Pools,
): boolean {
  return (
    model.uuid === file.uuid &&
    model.name === file.name &&
    model.notes === file.notes &&
    model.icon === file.icon &&
    model.customIcon === file.customIcon &&
    sameTimes(model.times, file.times) &&
    model.sections === file.sections &&
    model.groups.length === file.groups.length &&
    model.entries.length === file.entries.length &&
    model.groups.every((group, i) => {
      const other = file.groups[i];
      return other !== undefined && sameGroup(group, other, pools);
    }) &&
    model.entries.every((entry, i) => {
      const other = file.entries[i];
      return (
        other !== undefined &&
        sameState(entry, other, pools) &&
        entry.section === other.section &&
        entry.history.length === other.history.length &&
        entry.history.every((state, j) => {
          const past = other.history[j];
          return past !== undefined && sameState(state, past, pools);
        })
      );
    })
  );
}

/** The self-check before the download: same content read back. */
export function verifyKdbxExport(
  model: KdbxExportModel,
  file: KdbxFile,
): boolean {
  const { meta } = model;
  return (
    file.header.version === "4.0" &&
    file.header.cipher === "aes" &&
    file.header.kdf === "argon2id" &&
    file.meta.name === meta.name &&
    file.meta.description === meta.description &&
    file.meta.color === meta.color &&
    file.meta.historyMaxItems === meta.historyMaxItems &&
    file.meta.recycleBinEnabled === meta.recycleBinEnabled &&
    file.meta.recycleBinUuid === meta.recycleBinUuid &&
    model.customIcons.length === file.customIcons.length &&
    model.customIcons.every((icon) =>
      sameBytes(
        icon.data,
        file.customIcons.find((other) => other.uuid === icon.uuid)?.data,
      ),
    ) &&
    sameGroup(model.root, file.root, {
      model: model.binaries,
      file: file.binaries,
    })
  );
}

/**
 * `<vault name>-<YYYY-MM-DD>.kdbx` with the local date: reserved
 * and control characters become `_`, dots and spaces at the edges go, at
 * most 100 code points; an empty name becomes “KeeMan”.
 */
export function kdbxFileName(vaultName: string, date: Date): string {
  const cleaned = vaultName
    // eslint-disable-next-line no-control-regex -- control characters become _
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const name = Array.from(cleaned)
    .slice(0, 100)
    .join("")
    .replace(/[.\s]+$/, "");
  const day = [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  return `${name === "" ? "KeeMan" : name}-${day}.kdbx`;
}
