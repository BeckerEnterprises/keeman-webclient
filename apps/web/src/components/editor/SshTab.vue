<script setup lang="ts">
/**
 * The SSH section of the entry editor. Login name and password are the
 * entry's own; host, port and directory belong to the SSH access. Pasting
 * `user@host:port` or an `ssh://` URI into the host fills in the fields.
 * Trusted host keys can be pasted from `ssh-keyscan` or `known_hosts`.
 * The access may have its own private key for the login.
 */
import {
  hostKeyFingerprint,
  parseHostKey,
  parsePastedHostKeys,
  parseSshPaste,
  withHostKeys,
  SSH_DEFAULT_PORT,
  type SshAccess,
  type SshProblemKind,
  type SshValue,
} from "@keeman/core";
import { computed, reactive, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../ui/AppIcon";
import GeneratorPanel from "./GeneratorPanel.vue";
import SshKeySection from "./SshKeySection.vue";

const ssh = defineModel<SshValue>({ required: true });
const username = defineModel<string>("username", { required: true });
const password = defineModel<string>("password", { required: true });
const props = defineProps<{
  /** The stored value: an invalid one stays until replaced or removed. */
  stored: SshValue;
  problems: readonly SshProblemKind[];
  /** The stored entry, when editing one: its key can be installed. */
  entry?: { vaultId: string; entryId: string };
  /** No unsaved change to the access, user or password. */
  sshSaved?: boolean;
}>();
const { t } = useI18n();
const ids = {
  username: useId(),
  password: useId(),
  host: useId(),
  port: useId(),
  path: useId(),
  keys: useId(),
};
const shown = ref(false);
const generator = ref(false);

const current = computed<SshAccess>(() => {
  const value = ssh.value;
  return value !== null && value !== "invalid"
    ? value
    : {
        host: "",
        port: SSH_DEFAULT_PORT,
        path: "",
        hostKeys: [],
        privateKey: "",
      };
});
const portText = ref(String(current.value.port));

function update(change: Partial<SshAccess>): void {
  const next: SshAccess = {
    ...current.value,
    hostKeys: [...current.value.hostKeys],
    ...change,
  };
  const empty =
    next.host.trim() === "" &&
    next.port === SSH_DEFAULT_PORT &&
    next.path === "" &&
    next.privateKey === "";
  ssh.value = empty ? (props.stored === "invalid" ? "invalid" : null) : next;
}

function setPort(text: string): void {
  portText.value = text;
  const value = text.trim();
  update({
    port:
      value === ""
        ? SSH_DEFAULT_PORT
        : /^[0-9]{1,5}$/.test(value)
          ? Number(value)
          : Number.NaN,
  });
}

function onHostPaste(event: ClipboardEvent): void {
  const parts = parseSshPaste(event.clipboardData?.getData("text/plain") ?? "");
  if (!parts) return;
  event.preventDefault();
  if (parts.username !== undefined) username.value = parts.username;
  if (parts.port !== undefined) portText.value = String(parts.port);
  update({
    host: parts.host,
    ...(parts.port === undefined ? {} : { port: parts.port }),
    ...(parts.path === undefined ? {} : { path: parts.path }),
  });
}

function remove(): void {
  ssh.value = null;
  portText.value = String(SSH_DEFAULT_PORT);
}

function onKeydown(event: KeyboardEvent): void {
  // Escape closes the generator instead of the editor.
  if (event.key === "Escape" && generator.value) {
    event.stopPropagation();
    generator.value = false;
  }
}

const storedAccess = computed(() =>
  props.stored !== null && props.stored !== "invalid"
    ? props.stored
    : undefined,
);
/** Keys of the stored target go when host or port change (on saving). */
const oldKeys = computed(() => {
  const stored = storedAccess.value;
  const now = current.value;
  return stored &&
    (stored.host.toLowerCase() !== now.host.trim().toLowerCase() ||
      stored.port !== now.port)
    ? stored.hostKeys
    : [];
});
const shownKeys = computed(() =>
  current.value.hostKeys.filter((key) => !oldKeys.value.includes(key)),
);
const dropping = computed(() =>
  current.value.hostKeys.some((key) => oldKeys.value.includes(key)),
);
const fingerprints = reactive(new Map<string, string>());
watch(
  () => current.value.hostKeys,
  async (keys) => {
    for (const key of keys) {
      const parsed = parseHostKey(key);
      if (parsed && !fingerprints.has(key))
        fingerprints.set(key, await hostKeyFingerprint(parsed));
    }
  },
  { immediate: true },
);

const pasted = ref("");
const keysResult = ref<string>();

function addKeys(): void {
  const { keys, skipped } = parsePastedHostKeys(pasted.value);
  const before = current.value.hostKeys.length;
  const result = withHostKeys(current.value.hostKeys, keys);
  update({ hostKeys: result.keys });
  pasted.value = "";
  const added = result.keys.length - before;
  keysResult.value = [
    added > 0
      ? t("ssh.hostKeys.added", { count: added }, added)
      : t("ssh.hostKeys.noneAdded"),
    ...(skipped > 0
      ? [t("ssh.hostKeys.skipped", { count: skipped }, skipped)]
      : []),
    ...(result.full ? [t("ssh.hostKeys.full")] : []),
  ].join(" ");
}

function removeKey(key: string): void {
  update({ hostKeys: current.value.hostKeys.filter((k) => k !== key) });
  keysResult.value = undefined;
}

const problemText = (kind: SshProblemKind) => t(`editor.problems.${kind}`);
const hostProblem = computed(() =>
  props.problems.find(
    (p) => p === "ssh_host_missing" || p === "ssh_host_invalid",
  ),
);
</script>

<template>
  <div
    class="form editor-form ssh-tab"
    data-test="ssh-tab"
    @keydown="onKeydown"
  >
    <p
      v-if="ssh === 'invalid'"
      class="notice notice-warning"
      data-test="ssh-invalid"
    >
      {{ t("ssh.invalid") }}
    </p>
    <div class="field">
      <label :for="ids.username">{{ t("entry.username") }}</label>
      <input
        :id="ids.username"
        v-model="username"
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        data-test="ssh-username"
      />
    </div>
    <div class="field">
      <label :for="ids.password">{{ t("entry.password") }}</label>
      <div class="password-row">
        <input
          :id="ids.password"
          v-model="password"
          :type="shown ? 'text' : 'password'"
          autocomplete="new-password"
          spellcheck="false"
          data-test="ssh-password"
        />
        <button
          type="button"
          class="icon-button"
          :aria-pressed="shown"
          :aria-label="
            shown
              ? t('entry.hide', { field: t('entry.password') })
              : t('entry.show', { field: t('entry.password') })
          "
          data-test="ssh-password-show"
          @click="shown = !shown"
        >
          <AppIcon :ui="shown ? 'eyeOff' : 'eye'" />
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="t('generator.open')"
          :aria-expanded="generator"
          data-test="ssh-generate"
          @click="generator = !generator"
        >
          <AppIcon ui="generate" />
        </button>
      </div>
    </div>
    <GeneratorPanel
      v-if="generator"
      @use="
        (value) => {
          password = value;
          generator = false;
        }
      "
      @close="generator = false"
    />
    <div class="ssh-target">
      <div class="field ssh-host">
        <label :for="ids.host">{{ t("ssh.host") }}</label>
        <input
          :id="ids.host"
          :value="current.host"
          :placeholder="t('ssh.hostPlaceholder')"
          :aria-invalid="hostProblem !== undefined"
          autocomplete="off"
          spellcheck="false"
          autocapitalize="off"
          data-test="ssh-host"
          @input="update({ host: ($event.target as HTMLInputElement).value })"
          @paste="onHostPaste"
        />
      </div>
      <div class="field ssh-port">
        <label :for="ids.port">{{ t("ssh.port") }}</label>
        <input
          :id="ids.port"
          :value="portText"
          inputmode="numeric"
          :placeholder="String(SSH_DEFAULT_PORT)"
          :aria-invalid="problems.includes('ssh_port_invalid')"
          autocomplete="off"
          data-test="ssh-port"
          @input="setPort(($event.target as HTMLInputElement).value)"
        />
      </div>
    </div>
    <p
      v-if="hostProblem"
      class="text-error small-text"
      data-test="ssh-host-problem"
    >
      {{ problemText(hostProblem) }}
    </p>
    <p
      v-if="problems.includes('ssh_port_invalid')"
      class="text-error small-text"
      data-test="ssh-port-problem"
    >
      {{ problemText("ssh_port_invalid") }}
    </p>
    <p v-else class="muted small-text">{{ t("ssh.pasteHint") }}</p>
    <div class="field">
      <label :for="ids.path">{{ t("ssh.path") }}</label>
      <input
        :id="ids.path"
        :value="current.path"
        :placeholder="t('ssh.pathPlaceholder')"
        :aria-invalid="problems.includes('ssh_path_invalid')"
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        data-test="ssh-path"
        @input="update({ path: ($event.target as HTMLInputElement).value })"
      />
      <p
        v-if="problems.includes('ssh_path_invalid')"
        class="text-error small-text"
      >
        {{ problemText("ssh_path_invalid") }}
      </p>
    </div>
    <fieldset
      v-if="ssh !== null && ssh !== 'invalid'"
      class="ssh-host-keys"
      data-test="ssh-host-keys"
    >
      <legend>{{ t("ssh.hostKeys.label") }}</legend>
      <p v-if="shownKeys.length === 0" class="muted small-text">
        {{ t("ssh.hostKeys.none") }}
      </p>
      <ul v-else class="ssh-key-list">
        <li v-for="key in shownKeys" :key="key" data-test="ssh-host-key">
          <span>{{ key.split(" ")[0] }}</span>
          <span class="mono">{{ fingerprints.get(key) ?? "…" }}</span>
          <button
            type="button"
            class="icon-button"
            :aria-label="t('ssh.hostKeys.remove')"
            :title="t('ssh.hostKeys.remove')"
            data-test="ssh-host-key-remove"
            @click="removeKey(key)"
          >
            <AppIcon ui="delete" />
          </button>
        </li>
      </ul>
      <p
        v-if="dropping"
        class="muted small-text"
        data-test="ssh-host-keys-dropping"
      >
        {{ t("ssh.hostKeys.dropping") }}
      </p>
      <div class="field">
        <label :for="ids.keys">{{ t("ssh.hostKeys.paste") }}</label>
        <textarea
          :id="ids.keys"
          v-model="pasted"
          class="mono"
          rows="2"
          spellcheck="false"
          autocomplete="off"
          :placeholder="t('ssh.hostKeys.placeholder')"
          data-test="ssh-host-keys-paste"
        />
      </div>
      <div class="actions">
        <button
          type="button"
          class="secondary small"
          :disabled="pasted.trim() === ''"
          data-test="ssh-host-keys-add"
          @click="addKeys"
        >
          <AppIcon ui="plus" /> {{ t("ssh.hostKeys.add") }}
        </button>
      </div>
      <p
        v-if="keysResult"
        class="small-text"
        role="status"
        data-test="ssh-host-keys-result"
      >
        {{ keysResult }}
      </p>
      <p class="muted small-text">{{ t("ssh.hostKeys.hint") }}</p>
    </fieldset>
    <SshKeySection
      v-if="ssh !== 'invalid'"
      :model-value="current.privateKey"
      :entry="entry"
      :saved="sshSaved === true"
      @update:model-value="(value) => update({ privateKey: value })"
    />
    <div v-if="ssh !== null">
      <button
        type="button"
        class="secondary small"
        data-test="ssh-remove"
        @click="remove"
      >
        <AppIcon ui="delete" /> {{ t("ssh.remove") }}
      </button>
    </div>
  </div>
</template>
