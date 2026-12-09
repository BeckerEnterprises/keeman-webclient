<script setup lang="ts">
/**
 * One SSH session: the terminal, the question at the first connection and
 * the warning when the host key changed. The session itself lives in
 * `terminals.ts`.
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import type { TerminalTab } from "../../stores/terminals";
import { useVaultsStore } from "../../stores/vaults";
import {
  answerHostKey,
  attachTerminal,
  closeTerminal,
  fitTerminal,
  reconnectTerminal,
} from "../../terminals";
import AppDialog from "../ui/AppDialog.vue";
import AppIcon from "../ui/AppIcon";

const props = defineProps<{
  tab: TerminalTab;
  active: boolean;
  collapsed: boolean;
}>();
const { t } = useI18n();
const router = useRouter();
const vaults = useVaultsStore();
const screen = ref<HTMLDivElement>();
let observer: ResizeObserver | undefined;
let frame = 0;

const visible = computed(() => props.active && !props.collapsed);
const changed = computed(() =>
  props.tab.end?.reason === "host_key_changed" ? props.tab.end : undefined,
);

onMounted(() => {
  const element = screen.value;
  if (!element) return;
  attachTerminal(props.tab.id, element);
  observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      fitTerminal(props.tab.id);
    });
  });
  observer.observe(element);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  cancelAnimationFrame(frame);
});

function openEditor(): void {
  const { vaultId, entryId } = props.tab;
  const entry = vaults.vaults
    .find((v) => v.id === vaultId)
    ?.entries.get(entryId);
  if (entry?.writable)
    void router.push(
      `/vaults/${vaultId}/groups/${entry.groupId}/entries/${entryId}/edit`,
    );
}
</script>

<template>
  <div
    v-show="visible"
    class="terminal-view"
    role="tabpanel"
    :data-test="`terminal-${tab.id}`"
  >
    <div
      v-if="changed"
      class="notice notice-error terminal-warning"
      role="alert"
      data-test="terminal-host-key-changed"
    >
      <p>
        <AppIcon ui="warning" />
        <strong>{{ t("terminal.changed.title") }}</strong>
      </p>
      <p>{{ t("terminal.changed.text") }}</p>
      <p>
        {{ t("terminal.changed.presented") }}
        <span class="mono">{{ changed.presented }}</span>
      </p>
      <p>
        {{ t("terminal.changed.stored") }}
        <span v-for="fp in changed.stored" :key="fp" class="mono block">{{
          fp
        }}</span>
      </p>
      <button type="button" class="secondary" @click="openEditor">
        {{ t("terminal.changed.edit") }}
      </button>
    </div>
    <div ref="screen" class="terminal-screen" data-test="terminal-screen" />
    <div v-if="tab.phase === 'ended'" class="terminal-actions actions">
      <button
        type="button"
        data-test="terminal-reconnect"
        @click="reconnectTerminal(tab.id)"
      >
        {{ t("terminal.reconnect") }}
      </button>
      <button type="button" class="secondary" @click="closeTerminal(tab.id)">
        {{ t("terminal.close") }}
      </button>
    </div>
    <AppDialog
      v-if="tab.hostKey && active"
      :title="t('terminal.hostKey.title')"
      @close="answerHostKey(tab.id, false)"
    >
      <p>{{ t("terminal.hostKey.text", { target: tab.title }) }}</p>
      <p>
        {{ tab.hostKey.type }}<br />
        <span class="mono" data-test="terminal-host-key-fingerprint">{{
          tab.hostKey.fingerprint
        }}</span>
      </p>
      <p class="muted small-text">{{ t("terminal.hostKey.hint") }}</p>
      <template #actions>
        <button
          type="button"
          data-test="terminal-host-key-trust"
          @click="answerHostKey(tab.id, true)"
        >
          {{ t("terminal.hostKey.trust") }}
        </button>
        <button
          type="button"
          class="secondary"
          data-test="terminal-host-key-cancel"
          @click="answerHostKey(tab.id, false)"
        >
          {{ t("common.cancel") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>
