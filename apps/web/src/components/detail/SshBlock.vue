<script setup lang="ts">
/**
 * The SSH access of an entry: target and directory, the `ssh` command to
 * copy and, with the relay of the server, "Connect". The login name is the
 * entry's username as resolved for display.
 */
import { sshCommand, sshTarget, type SshValue } from "@keeman/core";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { copySecret } from "../../clipboard";
import { useSessionStore } from "../../stores/session";
import { openTerminal } from "../../terminals";
import AppIcon from "../ui/AppIcon";

const props = defineProps<{
  ssh: Exclude<SshValue, null>;
  username: string;
  /** Without the copy button, e.g. in the history. */
  readOnly?: boolean;
  /** The entry, for "Connect". */
  entry?: { vaultId: string; entryId: string };
  test?: string;
}>();
const { t } = useI18n();
const session = useSessionStore();

const access = computed(() =>
  props.ssh === "invalid" ? undefined : props.ssh,
);

const canConnect = computed(
  () => session.sshRelay && !props.readOnly && props.entry !== undefined,
);

function connect(): void {
  if (props.entry) void openTerminal(props.entry.vaultId, props.entry.entryId);
}

async function copy(): Promise<void> {
  if (!access.value) return;
  await copySecret(
    sshCommand(access.value, props.username),
    session.lockPolicy.clipboardClearSeconds,
  );
}
</script>

<template>
  <div class="secret-value ssh-block" :data-test="test">
    <dt>{{ t("ssh.label") }}</dt>
    <template v-if="access">
      <dd>
        <span
          class="value mono"
          :data-test="test ? `${test}-target` : undefined"
          >{{ sshTarget(access, username) }}</span
        >
        <button
          v-if="!readOnly"
          type="button"
          class="icon-button"
          :aria-label="t('ssh.copyCommand')"
          :title="t('ssh.copyCommand')"
          :data-test="test ? `${test}-copy` : undefined"
          @click="copy"
        >
          <AppIcon ui="copy" />
        </button>
        <button
          v-if="canConnect"
          type="button"
          class="secondary ssh-connect"
          :data-test="test ? `${test}-connect` : undefined"
          @click="connect"
        >
          <AppIcon ui="terminal" /> {{ t("ssh.connect") }}
        </button>
      </dd>
      <dd
        v-if="access.path !== ''"
        class="muted small-text"
        :data-test="test ? `${test}-path` : undefined"
      >
        {{ t("ssh.path") }}: <span class="mono">{{ access.path }}</span>
      </dd>
    </template>
    <dd
      v-else
      class="text-warning"
      :data-test="test ? `${test}-invalid` : undefined"
    >
      <AppIcon ui="warning" /> {{ t("ssh.invalidDetail") }}
    </dd>
  </div>
</template>
