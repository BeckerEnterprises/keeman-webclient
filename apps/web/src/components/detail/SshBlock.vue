<script setup lang="ts">
/**
 * The SSH access of an entry: target and directory, and the `ssh` command
 * to copy. The login name is the entry's username as resolved for display.
 */
import { sshCommand, sshTarget, type SshValue } from "@keeman/core";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { copySecret } from "../../clipboard";
import { useSessionStore } from "../../stores/session";
import AppIcon from "../ui/AppIcon";

const props = defineProps<{
  ssh: Exclude<SshValue, null>;
  username: string;
  /** Without the copy button, e.g. in the history. */
  readOnly?: boolean;
  test?: string;
}>();
const { t } = useI18n();
const session = useSessionStore();

const access = computed(() =>
  props.ssh === "invalid" ? undefined : props.ssh,
);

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
