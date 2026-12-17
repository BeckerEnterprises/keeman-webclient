<script setup lang="ts">
/**
 * A one-time code as single digit fields. A digit moves on, Backspace in an
 * empty field goes back, arrows move. Pasting or autofill spreads the
 * digits from the field it lands in; a full code always fills all fields.
 * When every field holds a digit, `complete` reports the code.
 */
import { computed, nextTick, ref, useId } from "vue";
import { useI18n } from "vue-i18n";

const props = withDefaults(
  defineProps<{
    /** Visible label of the group. */
    label: string;
    length?: number;
    disabled?: boolean;
    test?: string;
  }>(),
  { length: 6, disabled: false, test: undefined },
);
const emit = defineEmits<{ complete: [code: string] }>();
const code = defineModel<string>({ default: "" });
const { t } = useI18n();
const labelId = useId();
const firstId = useId();
const fields = ref<HTMLInputElement[]>([]);

const digits = computed(() =>
  Array.from({ length: props.length }, (_, i) => code.value[i] ?? ""),
);

function onlyDigits(text: string): string {
  return text.replace(/\D/g, "");
}

function setDigits(next: string[]): void {
  const joined = next.join("");
  code.value = joined;
  // Fields keep what the model says, also after a rejected character.
  void nextTick(() => {
    fields.value.forEach((field, i) => {
      field.value = next[i] ?? "";
    });
  });
  if (next.every((d) => d !== "") && joined.length === props.length)
    emit("complete", joined);
}

function focusField(index: number): void {
  const field = fields.value[Math.max(0, Math.min(index, props.length - 1))];
  field?.focus();
  field?.select();
}

/** Puts digits in from `index` on; a full code fills all fields. */
function spread(text: string, index: number): void {
  const found = onlyDigits(text);
  if (found === "") return;
  const start = found.length >= props.length ? 0 : index;
  const next = [...digits.value];
  for (let i = 0; i < found.length && start + i < props.length; i++)
    next[start + i] = found[i] ?? "";
  setDigits(next);
  // Behind the digits put in; the last field when the code is complete.
  focusField(
    next.every((d) => d !== "") ? props.length - 1 : start + found.length,
  );
}

function onInput(index: number, event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  const found = onlyDigits(value);
  // A digit typed into a filled field replaces it.
  const typed = "data" in event ? (event as InputEvent).data : null;
  const single = typed !== null && /^\d$/.test(typed) ? typed : undefined;
  if (found.length > 1 && single === undefined) {
    // Autofill or a paste the browser put in as text.
    spread(found, index);
    return;
  }
  const next = [...digits.value];
  next[index] = found.length > 1 ? (single ?? "") : found;
  setDigits(next);
  if (next[index] !== "") focusField(index + 1);
}

function onPaste(index: number, event: ClipboardEvent): void {
  event.preventDefault();
  spread(event.clipboardData?.getData("text/plain") ?? "", index);
}

function onKeydown(index: number, event: KeyboardEvent): void {
  if (event.key === "Backspace" && digits.value[index] === "" && index > 0) {
    event.preventDefault();
    const next = [...digits.value];
    next[index - 1] = "";
    setDigits(next);
    focusField(index - 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    focusField(index - 1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    focusField(index + 1);
  } else if (event.key === "Home") {
    event.preventDefault();
    focusField(0);
  } else if (event.key === "End") {
    event.preventDefault();
    focusField(props.length - 1);
  }
}

/** Empties all fields; the first gets the focus. */
function clear(): void {
  setDigits(Array.from({ length: props.length }, () => ""));
  void nextTick(() => {
    focusField(0);
  });
}

/** The first empty field, after the next render (fields may be enabled then). */
function focus(): void {
  void nextTick(() => {
    const firstEmpty = digits.value.findIndex((d) => d === "");
    focusField(firstEmpty === -1 ? 0 : firstEmpty);
  });
}

defineExpose({ clear, focus });
</script>

<template>
  <div class="field">
    <label :id="labelId" :for="firstId">{{ label }}</label>
    <div
      class="code-input"
      role="group"
      :aria-labelledby="labelId"
      :data-test="test"
    >
      <input
        v-for="(digit, i) in digits"
        :id="i === 0 ? firstId : undefined"
        :key="i"
        ref="fields"
        :value="digit"
        class="mono"
        type="text"
        inputmode="numeric"
        pattern="[0-9]"
        :autocomplete="i === 0 ? 'one-time-code' : 'off'"
        :name="i === 0 ? 'one-time-code' : undefined"
        :aria-label="t('codeInput.digit', { n: i + 1, of: length })"
        :disabled="disabled"
        spellcheck="false"
        data-test="code-digit"
        @input="onInput(i, $event)"
        @paste="onPaste(i, $event)"
        @keydown="onKeydown(i, $event)"
        @focus="($event.target as HTMLInputElement).select()"
      />
    </div>
  </div>
</template>
