import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "../i18n";
import CodeInput from "./CodeInput.vue";

function codeInput() {
  return mount(CodeInput, {
    attachTo: document.body,
    props: { label: "Code", "onUpdate:modelValue": undefined },
    global: { plugins: [i18n] },
  });
}

function fields(wrapper: VueWrapper) {
  return wrapper.findAll<HTMLInputElement>("[data-test=code-digit]");
}

function values(wrapper: VueWrapper): string {
  return fields(wrapper)
    .map((f) => f.element.value || "_")
    .join("");
}

async function type(wrapper: VueWrapper, index: number, text: string) {
  const field = fields(wrapper)[index];
  if (!field) throw new Error("no field");
  field.element.value = text;
  await field.trigger("input", { data: text });
  await flushPromises();
}

async function paste(wrapper: VueWrapper, index: number, text: string) {
  const field = fields(wrapper)[index];
  if (!field) throw new Error("no field");
  await field.trigger("paste", {
    clipboardData: { getData: () => text },
  });
  await flushPromises();
}

const completed = (wrapper: VueWrapper) =>
  (wrapper.emitted("complete") ?? []).map(([code]) => code);

afterEach(() => {
  document.body.replaceChildren();
});

describe("code input", () => {
  it("moves on with each digit and reports the full code once", async () => {
    const wrapper = codeInput();
    for (const [i, digit] of ["1", "2", "3", "4", "5"].entries()) {
      await type(wrapper, i, digit);
      expect(document.activeElement).toBe(fields(wrapper)[i + 1]?.element);
    }
    expect(completed(wrapper)).toEqual([]);
    await type(wrapper, 5, "6");
    expect(values(wrapper)).toBe("123456");
    expect(completed(wrapper)).toEqual(["123456"]);
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["123456"]);
  });

  it("fills every field from a code pasted into the first one", async () => {
    const wrapper = codeInput();
    await paste(wrapper, 0, " 123 456\n");
    expect(values(wrapper)).toBe("123456");
    expect(completed(wrapper)).toEqual(["123456"]);
  });

  it("puts a full code into all fields wherever it is pasted", async () => {
    const wrapper = codeInput();
    await paste(wrapper, 3, "654-321");
    expect(values(wrapper)).toBe("654321");
    expect(completed(wrapper)).toEqual(["654321"]);
  });

  it("spreads a shorter paste from the field it lands in", async () => {
    const wrapper = codeInput();
    await paste(wrapper, 2, "78");
    expect(values(wrapper)).toBe("__78__");
    expect(document.activeElement).toBe(fields(wrapper)[4]?.element);
    expect(completed(wrapper)).toEqual([]);
  });

  it("takes a code the browser fills into one field", async () => {
    const wrapper = codeInput();
    const first = fields(wrapper)[0];
    if (!first) throw new Error("no field");
    first.element.value = "246810";
    await first.trigger("input", { data: null });
    await flushPromises();
    expect(values(wrapper)).toBe("246810");
    expect(completed(wrapper)).toEqual(["246810"]);
  });

  it("drops other characters and replaces a digit typed over", async () => {
    const wrapper = codeInput();
    await type(wrapper, 0, "a");
    expect(values(wrapper)).toBe("______");
    await type(wrapper, 0, "1");
    // The caret behind the old digit: the field holds "15", 5 was typed.
    const first = fields(wrapper)[0];
    if (!first) throw new Error("no field");
    first.element.value = "15";
    await first.trigger("input", { data: "5" });
    await flushPromises();
    expect(values(wrapper)).toBe("5_____");
  });

  it("goes back with Backspace in an empty field and moves with the arrows", async () => {
    const wrapper = codeInput();
    await paste(wrapper, 0, "12");
    const third = fields(wrapper)[2];
    if (!third) throw new Error("no field");
    await third.trigger("keydown", { key: "Backspace" });
    await flushPromises();
    expect(values(wrapper)).toBe("1_____");
    expect(document.activeElement).toBe(fields(wrapper)[1]?.element);
    await fields(wrapper)[1]?.trigger("keydown", { key: "ArrowLeft" });
    expect(document.activeElement).toBe(fields(wrapper)[0]?.element);
    await fields(wrapper)[0]?.trigger("keydown", { key: "End" });
    expect(document.activeElement).toBe(fields(wrapper)[5]?.element);
  });

  it("is labelled as a group with one label per digit", () => {
    const wrapper = codeInput();
    const group = wrapper.get("[role=group]");
    const label = wrapper.get("label");
    expect(group.attributes("aria-labelledby")).toBe(label.attributes("id"));
    expect(fields(wrapper).map((f) => f.attributes("aria-label"))).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => `Ziffer ${String(n)} von 6`),
    );
    expect(fields(wrapper)[0]?.attributes("autocomplete")).toBe(
      "one-time-code",
    );
    expect(fields(wrapper)[1]?.attributes("autocomplete")).toBe("off");
  });
});
