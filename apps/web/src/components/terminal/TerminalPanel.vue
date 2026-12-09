<script setup lang="ts">
/**
 * The SSH terminals over the full width, one tab per session.
 */
import "@xterm/xterm/css/xterm.css";
import { useI18n } from "vue-i18n";
import { useTerminalsStore } from "../../stores/terminals";
import { closeTerminal } from "../../terminals";
import AppIcon from "../ui/AppIcon";
import TerminalView from "./TerminalView.vue";

const { t } = useI18n();
const terminals = useTerminalsStore();
</script>

<template>
  <section
    v-if="terminals.tabs.length > 0"
    class="terminal-panel"
    :aria-label="t('terminal.label')"
    data-test="terminal-panel"
  >
    <div class="terminal-tabs" role="tablist">
      <div
        v-for="tab in terminals.tabs"
        :key="tab.id"
        class="terminal-tab"
        :class="{ active: tab.id === terminals.active }"
      >
        <button
          type="button"
          role="tab"
          class="terminal-tab-select"
          :aria-selected="tab.id === terminals.active"
          :data-test="`terminal-tab-${tab.id}`"
          @click="terminals.select(tab.id)"
        >
          <AppIcon ui="terminal" />
          <span class="mono">{{ tab.title }}</span>
          <span class="muted small-text" data-test="terminal-phase">{{
            t(`terminal.phase.${tab.phase}`)
          }}</span>
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="t('terminal.closeTab', { target: tab.title })"
          :title="t('terminal.close')"
          :data-test="`terminal-close-${tab.id}`"
          @click="closeTerminal(tab.id)"
        >
          <AppIcon ui="close" />
        </button>
      </div>
      <button
        type="button"
        class="icon-button terminal-collapse"
        :aria-expanded="!terminals.collapsed"
        :aria-label="
          terminals.collapsed ? t('terminal.expand') : t('terminal.collapse')
        "
        :title="
          terminals.collapsed ? t('terminal.expand') : t('terminal.collapse')
        "
        data-test="terminal-collapse"
        @click="terminals.collapsed = !terminals.collapsed"
      >
        <AppIcon :ui="terminals.collapsed ? 'down' : 'up'" />
      </button>
    </div>
    <TerminalView
      v-for="tab in terminals.tabs"
      :key="tab.id"
      :tab="tab"
      :active="tab.id === terminals.active"
      :collapsed="terminals.collapsed"
    />
  </section>
</template>
