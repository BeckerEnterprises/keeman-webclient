<script setup lang="ts">
/**
 * The private key of an SSH access in the editor: make one (Ed25519) or
 * import one, copy the line for `authorized_keys` or the private key,
 * remove it, and install a saved key on the host. The SSH core makes and
 * checks keys in a worker of its own; the private key never shows as text.
 */
import {
  authorizedKeyLine,
  generateSshKey,
  hostKeyFingerprint,
  inspectSshKey,
  MAX_PRIVATE_KEY,
  normalizePrivateKey,
  sshKeyInfo,
  type SshKeyResult,
} from "@keeman/core";
import { computed, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import { copySecret } from "../../clipboard";
import { useSessionStore } from "../../stores/session";
import { openTerminal, spawnSshWorker } from "../../terminals";
import AppIcon from "../ui/AppIcon";

const key = defineModel<string>({ required: true });
const props = defineProps<{
  /** The stored entry, when editing one. */
  entry?: { vaultId: string; entryId: string };
  /** The access is saved as shown: installing uses the stored values. */
  saved: boolean;
}>();
const { t } = useI18n();
const session = useSessionStore();
const ids = { text: useId(), passphrase: useId(), file: useId() };

const info = computed(() =>
  key.value === "" ? undefined : sshKeyInfo(key.value),
);
const line = computed(() => (info.value ? authorizedKeyLine(info.value) : ""));
const fingerprint = ref<string>();
watch(
  info,
  async (value) => {
    fingerprint.value = value
      ? await hostKeyFingerprint({ type: value.type, wire: value.wire })
      : undefined;
  },
  { immediate: true },
);

const busy = ref(false);
const error = ref<string>();
const importing = ref(false);
const text = ref("");
const passphrase = ref("");
const needsPassphrase = ref(false);
const fileInput = ref<HTMLInputElement>();

/** `keeman <date>` in local time, as the comment of a new key. */
function defaultComment(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `keeman ${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function take(result: SshKeyResult): boolean {
  if (result.ok) {
    key.value = normalizePrivateKey(result.privateKey);
    error.value = undefined;
    return true;
  }
  error.value = t(`ssh.key.errors.${result.error}`);
  return false;
}

async function generate(): Promise<void> {
  busy.value = true;
  try {
    take(await generateSshKey(spawnSshWorker, defaultComment()));
  } finally {
    busy.value = false;
  }
}

function startImport(): void {
  importing.value = true;
  text.value = "";
  passphrase.value = "";
  needsPassphrase.value = false;
  error.value = undefined;
}

function cancelImport(): void {
  importing.value = false;
  text.value = "";
  passphrase.value = "";
  needsPassphrase.value = false;
  error.value = undefined;
}

async function readFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > MAX_PRIVATE_KEY) {
    error.value = t("ssh.key.errors.invalid");
    return;
  }
  text.value = await file.text();
}

async function importKey(): Promise<void> {
  if (text.value.length > MAX_PRIVATE_KEY) {
    error.value = t("ssh.key.errors.invalid");
    return;
  }
  // A readable comment stays; others get the default one.
  const comment = sshKeyInfo(text.value)?.comment || defaultComment();
  busy.value = true;
  try {
    const result = await inspectSshKey(
      spawnSshWorker,
      text.value,
      passphrase.value,
      comment,
    );
    if (!result.ok && result.error === "passphrase") {
      error.value = needsPassphrase.value
        ? t("ssh.key.errors.passphrase")
        : undefined;
      needsPassphrase.value = true;
      return;
    }
    if (take(result)) cancelImport();
  } finally {
    busy.value = false;
  }
}

async function copyLine(): Promise<void> {
  await copySecret(line.value, null);
}

async function copyPrivate(): Promise<void> {
  await copySecret(key.value, session.lockPolicy.clipboardClearSeconds);
}

/** With the relay, for a stored entry. */
const canInstall = computed(
  () => session.sshRelay && props.entry !== undefined,
);

function install(): void {
  if (props.entry && props.saved)
    void openTerminal(props.entry.vaultId, props.entry.entryId, {
      install: true,
    });
}

function remove(): void {
  key.value = "";
  error.value = undefined;
}
</script>

<template>
  <fieldset class="ssh-key" data-test="ssh-key">
    <legend>{{ t("ssh.key.label") }}</legend>
    <template v-if="info">
      <p class="ssh-key-info">
        <span data-test="ssh-key-type">{{ info.type }}</span>
        <span class="mono" data-test="ssh-key-fingerprint">{{
          fingerprint ?? "…"
        }}</span>
      </p>
      <p v-if="info.encrypted" class="muted small-text">
        {{ t("ssh.key.encrypted") }}
      </p>
      <p
        v-if="canInstall && !saved"
        class="muted small-text"
        data-test="ssh-key-save-first"
      >
        {{ t("ssh.key.saveFirst") }}
      </p>
      <div class="field">
        <span class="small-text muted">{{ t("ssh.key.publicLine") }}</span>
        <code class="ssh-key-line mono" data-test="ssh-key-line">{{
          line
        }}</code>
      </div>
      <div class="actions">
        <button
          type="button"
          class="secondary small"
          data-test="ssh-key-copy-line"
          @click="copyLine"
        >
          <AppIcon ui="copy" /> {{ t("ssh.key.copyLine") }}
        </button>
        <button
          type="button"
          class="secondary small"
          data-test="ssh-key-copy-private"
          @click="copyPrivate"
        >
          <AppIcon ui="copy" /> {{ t("ssh.key.copyPrivate") }}
        </button>
        <button
          v-if="canInstall"
          type="button"
          class="secondary small"
          :disabled="!saved"
          :title="saved ? undefined : t('ssh.key.saveFirst')"
          data-test="ssh-key-install"
          @click="install"
        >
          <AppIcon ui="terminal" /> {{ t("ssh.key.install") }}
        </button>
        <button
          type="button"
          class="secondary small"
          data-test="ssh-key-remove"
          @click="remove"
        >
          <AppIcon ui="delete" /> {{ t("ssh.key.remove") }}
        </button>
      </div>
    </template>
    <template v-else>
      <p v-if="key !== ''" class="text-error small-text">
        {{ t("editor.problems.ssh_key_invalid") }}
      </p>
      <p v-else class="muted small-text">{{ t("ssh.key.none") }}</p>
      <div v-if="!importing" class="actions">
        <button
          type="button"
          class="secondary small"
          :disabled="busy"
          data-test="ssh-key-generate"
          @click="generate"
        >
          <AppIcon ui="plus" /> {{ t("ssh.key.generate") }}
        </button>
        <button
          type="button"
          class="secondary small"
          :disabled="busy"
          data-test="ssh-key-import"
          @click="startImport"
        >
          {{ t("ssh.key.import") }}
        </button>
        <button
          v-if="key !== ''"
          type="button"
          class="secondary small"
          data-test="ssh-key-remove"
          @click="remove"
        >
          <AppIcon ui="delete" /> {{ t("ssh.key.remove") }}
        </button>
      </div>
      <div v-else class="ssh-key-import" data-test="ssh-key-import-form">
        <div class="field">
          <label :for="ids.text">{{ t("ssh.key.importText") }}</label>
          <textarea
            :id="ids.text"
            v-model="text"
            class="mono"
            rows="4"
            spellcheck="false"
            autocomplete="off"
            :placeholder="t('ssh.key.importPlaceholder')"
            data-test="ssh-key-import-text"
          />
        </div>
        <div class="actions">
          <button
            type="button"
            class="secondary small"
            data-test="ssh-key-import-file"
            @click="fileInput?.click()"
          >
            {{ t("ssh.key.importFile") }}
          </button>
          <input
            :id="ids.file"
            ref="fileInput"
            type="file"
            class="sr-only"
            tabindex="-1"
            data-test="ssh-key-import-file-input"
            @change="readFile"
          />
        </div>
        <div v-if="needsPassphrase" class="field">
          <label :for="ids.passphrase">{{ t("ssh.key.passphrase") }}</label>
          <input
            :id="ids.passphrase"
            v-model="passphrase"
            type="password"
            autocomplete="off"
            data-test="ssh-key-import-passphrase"
          />
        </div>
        <div class="actions">
          <button
            type="button"
            class="small"
            :disabled="busy || text.trim() === ''"
            data-test="ssh-key-import-apply"
            @click="importKey"
          >
            {{ t("ssh.key.importApply") }}
          </button>
          <button
            type="button"
            class="secondary small"
            :disabled="busy"
            @click="cancelImport"
          >
            {{ t("common.cancel") }}
          </button>
        </div>
      </div>
    </template>
    <p v-if="busy" class="muted small-text" role="status">
      {{ t("ssh.key.working") }}
    </p>
    <p
      v-if="error"
      class="text-error small-text"
      role="alert"
      data-test="ssh-key-error"
    >
      {{ error }}
    </p>
    <p class="muted small-text">{{ t("ssh.key.hint") }}</p>
  </fieldset>
</template>
