<script setup lang="ts">
/**
 * An icon as a small tile: it shows the chosen icon, and a click opens
 * the icon picker in a dialog of its own. The choice there takes effect
 * with "Apply"; "Cancel" and Escape leave the icon as it was.
 */
import type { IconRef } from "@keeman/core";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useVaultsStore } from "../../stores/vaults";
import AppDialog from "./AppDialog.vue";
import AppIcon from "./AppIcon";
import IconPicker from "./IconPicker.vue";

const props = defineProps<{
  label: string;
  noneLabel?: string;
  fallback: string;
  vaultId: string;
}>();
const model = defineModel<IconRef | null>({ required: true });
const { t } = useI18n();
const vaults = useVaultsStore();
const open = ref(false);
const choice = ref<IconRef | null>(null);

const custom = computed(() => {
  const value = model.value;
  if (value?.type !== "custom") return undefined;
  return vaults.vaults.find((v) => v.id === props.vaultId)?.icons.get(value.id);
});
const builtin = computed(() =>
  model.value?.type === "builtin" ? model.value.name : props.fallback,
);
const choiceName = computed(() => {
  const value = model.value;
  if (value === null) return props.noneLabel ?? props.fallback;
  if (value.type === "builtin") return value.name;
  return custom.value?.name || t("icons.unnamed");
});

function edit(): void {
  choice.value = model.value;
  open.value = true;
}

function apply(): void {
  model.value = choice.value;
  open.value = false;
}
</script>

<template>
  <fieldset class="icon-field">
    <legend>{{ label }}</legend>
    <button
      type="button"
      class="icon-field-button"
      :class="{ 'icon-field-none': model === null && noneLabel !== undefined }"
      :title="choiceName"
      :aria-label="t('icons.current', { label, choice: choiceName })"
      aria-haspopup="dialog"
      data-test="icon-field"
      @click="edit"
    >
      <AppIcon
        :src="custom?.src"
        :name="builtin"
        :fallback="fallback"
        :size="32"
      />
    </button>
  </fieldset>
  <AppDialog v-if="open" :title="label" wide @close="open = false">
    <div data-test="icon-dialog">
      <IconPicker
        v-model="choice"
        :label="label"
        :none-label="noneLabel"
        :fallback="fallback"
        :vault-id="vaultId"
        bare
      />
    </div>
    <template #actions>
      <button type="button" data-test="icon-dialog-apply" @click="apply">
        {{ t("icons.apply") }}
      </button>
      <button
        type="button"
        class="secondary"
        data-test="icon-dialog-cancel"
        @click="open = false"
      >
        {{ t("common.cancel") }}
      </button>
    </template>
  </AppDialog>
</template>
