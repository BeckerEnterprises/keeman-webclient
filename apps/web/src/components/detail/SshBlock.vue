<script setup lang="ts">
/**
 * The SSH access of an entry: target and directory, the `ssh` command to
 * copy and, with the relay of the server, "Connect". With a private key:
 * its type and fingerprint, the line for `authorized_keys` to copy and
 * "Install key on the server". The login name is the entry's username as
 * resolved for display. The private key itself never shows.
 */
import {
  authorizedKeyLine,
  hostKeyFingerprint,
  sshCommand,
  sshKeyInfo,
  sshTarget,
  type SshValue,
} from "@keeman/core";
import { computed, ref, watch } from "vue";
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

const key = computed(() =>
  access.value && access.value.privateKey !== ""
    ? sshKeyInfo(access.value.privateKey)
    : undefined,
);
const fingerprint = ref<string>();
watch(
  key,
  async (value) => {
    fingerprint.value = value
      ? await hostKeyFingerprint({ type: value.type, wire: value.wire })
      : undefined;
  },
  { immediate: true },
);

async function copyLine(): Promise<void> {
  if (key.value) await copySecret(authorizedKeyLine(key.value), null);
}

function install(): void {
  if (props.entry)
    void openTerminal(props.entry.vaultId, props.entry.entryId, {
      install: true,
    });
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
        ><span
          v-if="readOnly && access.privateKey !== ''"
          class="muted small-text"
          :data-test="test ? `${test}-with-key` : undefined"
        >
          ({{ t("ssh.key.withKey") }})</span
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
      <dd
        v-if="key && !readOnly"
        class="ssh-block-key"
        :data-test="test ? `${test}-key` : undefined"
      >
        <span class="muted small-text">{{ t("ssh.key.label") }}:</span>
        <span class="small-text">{{ key.type }}</span>
        <span class="mono small-text">{{ fingerprint ?? "…" }}</span>
        <button
          type="button"
          class="icon-button"
          :aria-label="t('ssh.key.copyLine')"
          :title="t('ssh.key.copyLine')"
          :data-test="test ? `${test}-copy-line` : undefined"
          @click="copyLine"
        >
          <AppIcon ui="copy" />
        </button>
        <button
          v-if="canConnect"
          type="button"
          class="secondary small"
          :data-test="test ? `${test}-install` : undefined"
          @click="install"
        >
          {{ t("ssh.key.install") }}
        </button>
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
