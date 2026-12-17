<script setup lang="ts">
/**
 * Entries of the selected group or of a search: ARIA grid, only
 * visible rows rendered, sortable columns, multiple selection with mouse and
 * keyboard, drag into the tree. In the list of one group the sections show
 * as headings, and in the manual order ("No.") entries move by drag and
 * drop and Alt+arrows. Vault content is text only.
 */
import type { EntrySummary, MoveTarget, VaultView } from "@keeman/core";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { dragged, endDrag, startDrag, type DragPayload } from "../../dnd";
import { formatDate } from "../../format";
import { currentLocale } from "../../i18n";
import { customIconSrc } from "../../custom-icons";
import { useBrowseStore } from "../../stores/browse";
import { useToastStore } from "../../stores/toast";
import type { ViewLayout } from "../../storage";
import { useActions } from "../../views/main/actions";
import { useSessionStore } from "../../stores/session";
import { useVaultsStore } from "../../stores/vaults";
import AppIcon from "../ui/AppIcon";
import ContextMenu from "../ui/ContextMenu.vue";
import type { MenuItem } from "../ui/menu";
import type { ListGroup } from "./list-group";
import TotpCell from "./TotpCell.vue";
import VirtualList from "./VirtualList.vue";

const props = defineProps<{
  entries: readonly EntrySummary[];
  activeId?: string;
  searching: boolean;
  /** Group names of the path, for search results. */
  pathOf: (entry: EntrySummary) => string;
  /** Set when the list shows exactly one group. */
  group?: ListGroup;
}>();
const { t } = useI18n();
const browse = useBrowseStore();
const actions = useActions();
const session = useSessionStore();
const vaults = useVaultsStore();
const toasts = useToastStore();
const vaultById = computed(
  () => new Map<string, VaultView>(vaults.vaults.map((v) => [v.id, v])),
);
const list = ref<{ scrollToIndex(index: number): void }>();
const grid = ref<HTMLElement>();
/** Key of the focused row: an entry ID or `section:<id>`. */
const focusKey = ref<string>();

type Row =
  | { kind: "entry"; key: string; entry: EntrySummary }
  | {
      kind: "section";
      key: string;
      id: string;
      name: string;
      /** The part above: the previous section, `null` for none. */
      above: string | null;
    };

const columns: ViewLayout["sort"][] = ["title", "username", "url", "modified"];

/** Entries in the chosen order; "No." keeps the order given. */
const sorted = computed(() => {
  const { sort, dir } = browse.layout;
  const factor = dir === "asc" ? 1 : -1;
  if (sort === "position") {
    const list = [...props.entries];
    return dir === "asc" ? list : list.reverse();
  }
  const collator = new Intl.Collator(currentLocale(), {
    numeric: true,
    sensitivity: "base",
  });
  const value = (entry: EntrySummary): string =>
    sort === "modified" ? (entry.modified ?? "") : entry[sort];
  return [...props.entries].sort(
    (a, b) =>
      factor *
        (sort === "modified"
          ? value(a).localeCompare(value(b))
          : collator.compare(value(a), value(b))) ||
      collator.compare(a.title, b.title) ||
      a.id.localeCompare(b.id),
  );
});

/** Entries without a section, then each section's heading and entries. */
const rows = computed<Row[]>(() => {
  const entryRow = (entry: EntrySummary): Row => ({
    kind: "entry",
    key: entry.id,
    entry,
  });
  const sections = props.group?.sections ?? [];
  if (sections.length === 0) return sorted.value.map(entryRow);
  const known = new Set(sections.map((s) => s.id));
  const of = (entry: EntrySummary) =>
    entry.section !== undefined && known.has(entry.section)
      ? entry.section
      : undefined;
  const result: Row[] = sorted.value
    .filter((e) => of(e) === undefined)
    .map(entryRow);
  sections.forEach((section, i) => {
    result.push({
      kind: "section",
      key: `section:${section.id}`,
      id: section.id,
      name: section.name,
      above: sections[i - 1]?.id ?? null,
    });
    result.push(
      ...sorted.value.filter((e) => of(e) === section.id).map(entryRow),
    );
  });
  return result;
});

/** Entries in the order shown, for ranges and "select all". */
const shown = computed(() =>
  rows.value.flatMap((row) => (row.kind === "entry" ? [row.entry] : [])),
);

/** The TOTP column only when enabled and some entry has TOTP. */
const withTotp = computed(
  () =>
    session.settings.showTotpColumn &&
    props.entries.some((entry) => entry.totp !== "none"),
);
const selected = computed(() => new Set(browse.selection));
const activeIndex = computed(() => {
  const key = focusKey.value ?? props.activeId;
  return rows.value.findIndex((row) => row.key === key);
});
const tabKey = computed(() => rows.value[Math.max(0, activeIndex.value)]?.key);
/** Entries and sections of the group can change. */
const movable = computed(() => props.group?.writable === true);
/** Entries move only in the manual order, ascending. */
const reorderable = computed(
  () =>
    movable.value &&
    browse.layout.sort === "position" &&
    browse.layout.dir === "asc",
);

watch(
  () => props.activeId,
  (id) => {
    if (id) focusKey.value = id;
  },
  { immediate: true },
);

function now(): string {
  return new Date().toISOString();
}

function title(entry: EntrySummary): string {
  return entry.title === "" ? t("entry.untitled") : entry.title;
}

function sortBy(column: ViewLayout["sort"]): void {
  const { sort, dir } = browse.layout;
  browse.setLayout({
    sort: column,
    dir: sort === column && dir === "asc" ? "desc" : "asc",
  });
}

function ariaSort(
  column: ViewLayout["sort"],
): "ascending" | "descending" | "none" {
  if (browse.layout.sort !== column) return "none";
  return browse.layout.dir === "asc" ? "ascending" : "descending";
}

function focusElement(key: string): void {
  void nextTick(() =>
    grid.value
      ?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)
      ?.focus(),
  );
}

function focusRow(index: number, extend = false): void {
  const row = rows.value[Math.max(0, Math.min(rows.value.length - 1, index))];
  if (!row) return;
  focusKey.value = row.key;
  list.value?.scrollToIndex(rows.value.indexOf(row));
  focusElement(row.key);
  // A heading takes the focus, never the selection.
  if (row.kind === "section") return;
  const entry = row.entry;
  if (extend) {
    const order = shown.value;
    const at = order.indexOf(entry);
    const anchor = order.findIndex((e) => e.id === browse.anchor);
    const [from, to] =
      anchor < 0 ? [at, at] : [Math.min(anchor, at), Math.max(anchor, at)];
    browse.select(
      order.slice(from, to + 1).map((e) => e.id),
      browse.anchor,
    );
  } else {
    browse.select([entry.id]);
    actions.openEntry(entry.vaultId, entry.id);
  }
}

function onClick(event: MouseEvent, entry: EntrySummary): void {
  focusKey.value = entry.id;
  if (event.shiftKey) {
    focusRow(
      rows.value.findIndex((r) => r.key === entry.id),
      true,
    );
  } else if (event.ctrlKey || event.metaKey) {
    const set = new Set(browse.selection);
    if (set.has(entry.id)) set.delete(entry.id);
    else set.add(entry.id);
    browse.select([...set], entry.id);
  } else {
    browse.select([entry.id]);
    actions.openEntry(entry.vaultId, entry.id);
  }
}

/** The focused row, if it is a heading. */
function focusedSection(): Extract<Row, { kind: "section" }> | undefined {
  const row = rows.value[activeIndex.value];
  return row?.kind === "section" ? row : undefined;
}

/**
 * Alt+arrow: a focused heading moves its section, otherwise the selected
 * entries move one place.
 */
/**
 * After a move the row is elsewhere in the DOM, and moving an element
 * takes its focus: it goes back to the row, unless it went elsewhere.
 */
async function keepFocus(key: string, moved: Promise<void>): Promise<void> {
  await moved;
  await nextTick();
  const active = document.activeElement;
  if (active && active !== document.body && !grid.value?.contains(active))
    return;
  const index = rows.value.findIndex((row) => row.key === key);
  if (index < 0) return;
  focusKey.value = key;
  list.value?.scrollToIndex(index);
  focusElement(key);
}

function moveBy(direction: -1 | 1): void {
  const group = props.group;
  const section = focusedSection();
  if (group && section) {
    if (!movable.value) return;
    void keepFocus(
      section.key,
      actions.moveSection(group.vaultId, group.groupId, section.id, direction),
    );
    return;
  }
  if (!group) return;
  if (!reorderable.value) {
    if (movable.value) toasts.show("list.sortToMove");
    return;
  }
  const ids =
    browse.selection.length > 0
      ? browse.selection
      : focusKey.value
        ? [focusKey.value]
        : [];
  const entries = shown.value.filter((e) => ids.includes(e.id));
  if (entries.length === 0 || entries.some((e) => !e.writable)) return;
  const key = focusKey.value ?? entries[0]?.id ?? "";
  void keepFocus(
    key,
    actions.reorderEntries(
      group.vaultId,
      entries.map((e) => e.id),
      direction,
    ),
  );
}

function onKeydown(event: KeyboardEvent): void {
  const index = activeIndex.value;
  const page = Math.max(
    1,
    Math.floor((grid.value?.clientHeight ?? 400) / 34) - 1,
  );
  const extend = event.shiftKey;
  const section = focusedSection();
  if (section && onSectionKey(event, section)) return;
  const row = rows.value[index];
  if (
    row?.kind === "entry" &&
    (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
  ) {
    event.preventDefault();
    openEntryMenu(row.entry);
    return;
  }
  switch (event.key) {
    case "ArrowDown":
      if (event.altKey) return;
      focusRow(index + 1, extend);
      break;
    case "ArrowUp":
      if (event.altKey) return;
      focusRow(index - 1, extend);
      break;
    case "PageDown":
      focusRow(index + page, extend);
      break;
    case "PageUp":
      focusRow(index - page, extend);
      break;
    case "Home":
      focusRow(0, extend);
      break;
    case "End":
      focusRow(rows.value.length - 1, extend);
      break;
    case " ": {
      if (!(event.ctrlKey || event.metaKey)) return;
      const id = tabKey.value;
      if (!id) return;
      const set = new Set(browse.selection);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      browse.select([...set], id);
      break;
    }
    case "a":
      if (!(event.ctrlKey || event.metaKey)) return;
      browse.select(
        shown.value.map((e) => e.id),
        tabKey.value,
      );
      break;
    default:
      return;
  }
  event.preventDefault();
}

// ------------------------------------------------------------ sections

// ------------------------------------------------------------ menus

type SectionRow = Extract<Row, { kind: "section" }>;

/** The menu of a heading or of an entry, at a point. */
const menu = ref<
  | { kind: "section"; section: SectionRow; x: number; y: number }
  | { kind: "entry"; entry: EntrySummary; x: number; y: number }
>();

function entryMenu(entry: EntrySummary): MenuItem[] {
  const restore: MenuItem[] = entry.inTrash
    ? [
        {
          key: "restore",
          label: t("tree.restore"),
          ui: "restore",
          disabled: !entry.writable,
        },
      ]
    : [];
  return [
    ...restore,
    {
      key: "edit",
      label: t("list.entryMenu.edit"),
      ui: "edit",
      disabled: !entry.writable,
    },
    {
      key: "delete",
      label: entry.inTrash
        ? t("tree.deletePermanently")
        : t("list.entryMenu.delete"),
      ui: "delete",
      danger: true,
      disabled: !entry.writable,
    },
  ];
}

const menuItems = computed<MenuItem[]>(() => {
  const current = menu.value;
  if (!current) return [];
  if (current.kind === "entry") return entryMenu(current.entry);
  const section = current.section;
  const all = props.group?.sections ?? [];
  const at = all.findIndex((s) => s.id === section.id);
  const disabled = !movable.value;
  return [
    {
      key: "rename",
      label: t("list.section.rename"),
      ui: "edit",
      disabled,
    },
    {
      key: "up",
      label: t("list.section.up"),
      ui: "up",
      disabled: disabled || at <= 0,
    },
    {
      key: "down",
      label: t("list.section.down"),
      ui: "down",
      disabled: disabled || at >= all.length - 1,
    },
    {
      key: "dissolve",
      label: t("list.section.dissolve"),
      ui: "delete",
      danger: true,
      disabled,
    },
  ];
});

/** Below the row unless a pointer gives the place. */
function menuPlace(key: string, x?: number, y?: number) {
  const box = grid.value
    ?.querySelector(`[data-row-key="${CSS.escape(key)}"]`)
    ?.getBoundingClientRect();
  return {
    x: x ?? (box ? box.left + 24 : 0),
    y: y ?? (box ? box.bottom : 0),
  };
}

function openMenu(section: SectionRow, x?: number, y?: number): void {
  focusKey.value = section.key;
  menu.value = { kind: "section", section, ...menuPlace(section.key, x, y) };
}

/** The menu of an entry; an entry outside the selection becomes it. */
function openEntryMenu(entry: EntrySummary, x?: number, y?: number): void {
  focusKey.value = entry.id;
  if (!selected.value.has(entry.id)) browse.select([entry.id], entry.id);
  menu.value = { kind: "entry", entry, ...menuPlace(entry.id, x, y) };
}

function onMenu(key: string): void {
  const current = menu.value;
  menu.value = undefined;
  if (current?.kind === "entry") {
    onEntryMenu(key, current.entry);
    return;
  }
  const group = props.group;
  if (!current || !group) return;
  const section = current.section;
  const { vaultId, groupId } = group;
  if (key === "rename") actions.renameSection(vaultId, groupId, section.id);
  else if (key === "up" || key === "down")
    void keepFocus(
      section.key,
      actions.moveSection(vaultId, groupId, section.id, key === "up" ? -1 : 1),
    );
  else if (key === "dissolve")
    actions.dissolveSection(vaultId, groupId, section.id);
}

function onEntryMenu(key: string, entry: EntrySummary): void {
  if (key === "edit") {
    actions.editEntry(entry.vaultId, entry.id);
    return;
  }
  // Restore and delete act on the selection the entry belongs to.
  const ids = selected.value.has(entry.id) ? browse.selection : [entry.id];
  const items = shown.value
    .filter((e) => ids.includes(e.id) && e.vaultId === entry.vaultId)
    .map((e) => ({ kind: "entry" as const, id: e.id }));
  if (key === "restore") actions.restore(entry.vaultId, items);
  else if (key === "delete") actions.remove(entry.vaultId, items);
}

/** Keys on a heading; `true` if handled. Nothing acts on entries there. */
function onSectionKey(
  event: KeyboardEvent,
  section: Extract<Row, { kind: "section" }>,
): boolean {
  const group = props.group;
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
  if (
    group &&
    movable.value &&
    plain &&
    (event.key === "F2" || event.key === "Enter")
  ) {
    actions.renameSection(group.vaultId, group.groupId, section.id);
  } else if (
    event.key === "ContextMenu" ||
    (event.key === "F10" && event.shiftKey)
  ) {
    openMenu(section);
  } else if (
    ["Delete", "Backspace", "Enter", "e", "b", "u", "t", " "].includes(
      event.key,
    ) &&
    !event.altKey
  ) {
    // Shortcuts for entries do not act while a heading has the focus.
  } else return false;
  event.preventDefault();
  return true;
}

// ------------------------------------------------------------ drag and drop

const dropTarget = ref<{ key: string; position: "before" | "after" }>();

function onDragStart(event: DragEvent, entry: EntrySummary): void {
  const ids = selected.value.has(entry.id) ? browse.selection : [entry.id];
  const entries = shown.value.filter((e) => ids.includes(e.id) && e.writable);
  if (entries.length === 0) {
    event.preventDefault();
    return;
  }
  startDrag(event, {
    vaultId: entry.vaultId,
    items: entries
      .filter((e) => e.vaultId === entry.vaultId)
      .map((e) => ({ kind: "entry" as const, id: e.id })),
  });
}

/**
 * The first entry of `section` from row `from` on that is not dragged:
 * moved entries are no neighbours of their own new place.
 */
function firstFree(
  from: number,
  section: string | null,
  dragging: ReadonlySet<string>,
): string | undefined {
  for (let i = from; i < rows.value.length; i++) {
    const row = rows.value[i];
    if (!row || row.kind === "section") return undefined;
    if ((row.entry.section ?? null) !== section) return undefined;
    if (!dragging.has(row.entry.id)) return row.entry.id;
  }
  return undefined;
}

function dropAt(
  event: DragEvent,
  row: Row,
  payload: DragPayload,
): { position: "before" | "after"; target: MoveTarget } | undefined {
  const group = props.group;
  if (!group || payload.vaultId !== group.vaultId) return undefined;
  if (payload.items.some((item) => item.kind !== "entry")) return undefined;
  const element = event.currentTarget as HTMLElement;
  const box = element.getBoundingClientRect();
  const index = rows.value.indexOf(row);
  const dragging = new Set(payload.items.map((i) => i.id));
  const base = { vaultId: group.vaultId, groupId: group.groupId };
  if (row.kind === "section") {
    // Upper quarter: the end of the part above; else the section's start.
    if (event.clientY - box.top < box.height / 4)
      return {
        position: "before",
        target: { ...base, section: row.above },
      };
    return {
      position: "after",
      target: {
        ...base,
        section: row.id,
        beforeEntry: firstFree(index + 1, row.id, dragging),
      },
    };
  }
  const section = row.entry.section ?? null;
  const before = event.clientY - box.top < box.height / 2;
  return {
    position: before ? "before" : "after",
    target: {
      ...base,
      section,
      beforeEntry: firstFree(before ? index : index + 1, section, dragging),
    },
  };
}

function onDragOver(event: DragEvent, row: Row): void {
  const payload = dragged(event);
  if (!payload || !reorderable.value) return;
  const drop = dropAt(event, row, payload);
  if (
    !drop ||
    !vaults.engine().canMove(payload.vaultId, payload.items, drop.target).ok
  ) {
    dropTarget.value = undefined;
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  dropTarget.value = { key: row.key, position: drop.position };
}

function onDrop(event: DragEvent, row: Row): void {
  const payload = dragged(event);
  dropTarget.value = undefined;
  if (!payload || !reorderable.value) return;
  const drop = dropAt(event, row, payload);
  if (!drop) return;
  event.preventDefault();
  endDrag();
  actions.drop(payload, drop.target);
}

function onDragLeave(row: Row): void {
  if (dropTarget.value?.key === row.key) dropTarget.value = undefined;
}

defineExpose({
  focus: () => {
    focusRow(Math.max(0, activeIndex.value));
  },
  moveBy,
});
</script>

<template>
  <div
    ref="grid"
    class="entry-list"
    role="grid"
    :aria-label="searching ? t('list.results') : t('list.label')"
    :aria-rowcount="rows.length + 1"
    aria-multiselectable="true"
    data-test="entry-list"
    @keydown="onKeydown"
  >
    <div role="rowgroup" class="list-head">
      <div
        role="row"
        aria-rowindex="1"
        class="list-row list-header"
        :class="{ 'with-path': searching, 'with-totp': withTotp }"
      >
        <span
          role="columnheader"
          class="col-position"
          :aria-sort="ariaSort('position')"
        >
          <button
            type="button"
            class="link sort-button"
            :title="t('list.columns.positionLong')"
            data-test="sort-position"
            @click="sortBy('position')"
          >
            {{ t("list.columns.position") }}
            <AppIcon
              v-if="browse.layout.sort === 'position'"
              :ui="browse.layout.dir === 'asc' ? 'up' : 'down'"
              :size="12"
            />
          </button>
        </span>
        <span role="columnheader" class="col-icon"
          ><span class="sr-only">{{ t("list.icon") }}</span></span
        >
        <template v-for="column in columns" :key="column">
          <span
            v-if="column === 'modified' && withTotp"
            role="columnheader"
            class="col-totp"
            data-test="totp-column"
            >{{ t("list.columns.totp") }}</span
          >
          <span
            role="columnheader"
            :class="`col-${column}`"
            :aria-sort="ariaSort(column)"
          >
            <button
              type="button"
              class="link sort-button"
              :data-test="`sort-${column}`"
              @click="sortBy(column)"
            >
              {{ t(`list.columns.${column}`) }}
              <AppIcon
                v-if="browse.layout.sort === column"
                :ui="browse.layout.dir === 'asc' ? 'up' : 'down'"
                :size="12"
              />
            </button>
          </span>
        </template>
        <span v-if="searching" role="columnheader" class="col-path">{{
          t("list.columns.path")
        }}</span>
      </div>
    </div>
    <VirtualList
      ref="list"
      class="list-body"
      :items="rows"
      :item-key="(row) => row.key"
      :active="activeIndex"
    >
      <template #default="{ item: row, index }">
        <div
          v-if="row.kind === 'section'"
          role="row"
          class="list-row section-row"
          :class="{
            'drop-before':
              dropTarget?.key === row.key && dropTarget.position === 'before',
            'drop-after':
              dropTarget?.key === row.key && dropTarget.position === 'after',
          }"
          :aria-rowindex="index + 2"
          :tabindex="row.key === tabKey ? 0 : -1"
          data-test="section-row"
          :data-row-key="row.key"
          :data-section-id="row.id"
          @click="focusKey = row.key"
          @focus="focusKey = row.key"
          @contextmenu.prevent="openMenu(row, $event.clientX, $event.clientY)"
          @dragover="onDragOver($event, row)"
          @dragleave="onDragLeave(row)"
          @drop="onDrop($event, row)"
        >
          <span role="gridcell" class="section-cell" aria-colspan="99">
            <span class="section-name" data-test="section-name">{{
              row.name
            }}</span>
            <span v-if="row.name === ''" class="sr-only">{{
              t("list.section.unnamed")
            }}</span>
            <span class="section-line" aria-hidden="true"></span>
            <button
              v-if="movable"
              type="button"
              class="icon-button tiny section-menu"
              tabindex="-1"
              :aria-label="t('list.section.menu')"
              data-test="section-menu"
              @click.stop="openMenu(row)"
            >
              <AppIcon ui="menu" :size="14" />
            </button>
          </span>
        </div>
        <div
          v-else
          role="row"
          class="list-row"
          :class="{
            selected: selected.has(row.entry.id),
            active: row.entry.id === activeId,
            expired: row.entry.expires !== null && row.entry.expires <= now(),
            'with-path': searching,
            'with-totp': withTotp,
            'drop-before':
              dropTarget?.key === row.key && dropTarget.position === 'before',
            'drop-after':
              dropTarget?.key === row.key && dropTarget.position === 'after',
          }"
          :aria-rowindex="index + 2"
          :aria-selected="selected.has(row.entry.id)"
          :tabindex="row.key === tabKey ? 0 : -1"
          :draggable="row.entry.writable"
          data-test="entry-row"
          :data-row-key="row.key"
          :data-entry-id="row.entry.id"
          @click="onClick($event, row.entry)"
          @dblclick="actions.editEntry(row.entry.vaultId, row.entry.id)"
          @contextmenu.prevent="
            openEntryMenu(row.entry, $event.clientX, $event.clientY)
          "
          @focus="focusKey = row.key"
          @dragstart="onDragStart($event, row.entry)"
          @dragend="endDrag()"
          @dragover="onDragOver($event, row)"
          @dragleave="onDragLeave(row)"
          @drop="onDrop($event, row)"
        >
          <span
            role="gridcell"
            class="col-position"
            data-test="entry-position"
            >{{ row.entry.position }}</span
          >
          <span role="gridcell" class="col-icon"
            ><AppIcon
              :name="row.entry.icon"
              :src="
                customIconSrc(
                  vaultById.get(row.entry.vaultId),
                  row.entry.customIcon,
                )
              "
          /></span>
          <span role="gridcell" class="col-title" data-test="entry-title">
            {{ title(row.entry) }}
            <span
              v-if="row.entry.problem === 'orphan'"
              class="tag text-warning"
              >{{ t("tree.orphan") }}</span
            >
            <span
              v-if="row.entry.rollback || row.entry.readOnly"
              class="tag text-error"
            >
              <AppIcon ui="warning" :size="12" />
            </span>
          </span>
          <span
            role="gridcell"
            class="col-username"
            data-test="entry-username"
            >{{ row.entry.username }}</span
          >
          <span role="gridcell" class="col-url" data-test="entry-url">{{
            row.entry.url
          }}</span>
          <span v-if="withTotp" role="gridcell" class="col-totp">
            <TotpCell
              v-if="row.entry.totp !== 'none'"
              :vault-id="row.entry.vaultId"
              :entry-id="row.entry.id"
            />
          </span>
          <span role="gridcell" class="col-modified">{{
            formatDate(row.entry.modified)
          }}</span>
          <span v-if="searching" role="gridcell" class="col-path">{{
            pathOf(row.entry)
          }}</span>
        </div>
      </template>
    </VirtualList>
    <p v-if="rows.length === 0" class="muted list-empty" data-test="list-empty">
      {{ searching ? t("list.noResults") : t("list.empty") }}
    </p>
    <ContextMenu
      v-if="menu"
      :items="menuItems"
      :x="menu.x"
      :y="menu.y"
      :label="
        menu.kind === 'entry'
          ? t('list.entryMenu.label')
          : t('list.section.menu')
      "
      @select="onMenu"
      @close="menu = undefined"
    />
  </div>
</template>
