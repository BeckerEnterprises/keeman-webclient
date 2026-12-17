<script setup lang="ts">
/** New section or its new name; an empty name shows only a line. */
import { onMounted, ref, useId } from "vue";
import { useI18n } from "vue-i18n";
import AppDialog from "../ui/AppDialog.vue";

const props = defineProps<{
  /** The current name when renaming. */
  name?: string;
  busy: boolean;
}>();
const emit = defineEmits<{ save: [name: string]; close: [] }>();
const { t } = useI18n();
const id = useId();
const name = ref(props.name ?? "");
const invalid = ref(false);

function save(): void {
  const trimmed = name.value.trim();
  invalid.value = Array.from(trimmed).length > 256;
  if (invalid.value) return;
  emit("save", trimmed);
}

onMounted(() => document.getElementById(id)?.focus());
</script>

<template>
  <AppDialog
    :title="
      props.name === undefined
        ? t('list.section.new')
        : t('list.section.rename')
    "
    @close="emit('close')"
  >
    <div class="form" data-test="section-dialog">
      <div class="field">
        <label :for="id">{{ t("list.section.name") }}</label>
        <input
          :id="id"
          v-model="name"
          maxlength="256"
          data-test="section-dialog-name"
          @keydown.enter.prevent="save"
        />
        <p class="hint">{{ t("list.section.nameHint") }}</p>
        <p v-if="invalid" class="text-error small-text">
          {{ t("error.sync_invalid_name") }}
        </p>
      </div>
    </div>
    <template #actions>
      <button
        type="button"
        :disabled="busy"
        data-test="section-dialog-save"
        @click="save"
      >
        {{ t("common.save") }}
      </button>
      <button type="button" class="secondary" @click="emit('close')">
        {{ t("common.cancel") }}
      </button>
    </template>
  </AppDialog>
</template>
