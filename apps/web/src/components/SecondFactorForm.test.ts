import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../i18n";
import { WebauthnError } from "../webauthn";
import SecondFactorForm from "./SecondFactorForm.vue";

// A passkey that is offered first starts without a click; cancelling that
// start leaves the step quietly, a cancel after a click is reported.

function form(
  methods: ("totp" | "webauthn" | "backup_code")[],
  passkey: () => Promise<void>,
) {
  return mount(SecondFactorForm, {
    attachTo: document.body,
    props: {
      methods,
      totp: vi.fn(() => Promise.resolve()),
      backupCode: vi.fn(() => Promise.resolve()),
      passkey,
    },
    global: { plugins: [i18n] },
  });
}

// happy-dom has no WebAuthn: just enough for the form to offer passkeys.
const credentials = Object.getOwnPropertyDescriptor(navigator, "credentials");

beforeEach(() => {
  i18n.global.locale.value = "de";
  vi.stubGlobal("PublicKeyCredential", vi.fn());
  Object.defineProperty(navigator, "credentials", {
    configurable: true,
    value: { create: vi.fn(), get: vi.fn() },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (credentials) Object.defineProperty(navigator, "credentials", credentials);
  else Reflect.deleteProperty(navigator, "credentials");
  document.body.replaceChildren();
});

describe("second factor with a passkey", () => {
  it("starts the passkey at once when it comes first", async () => {
    const passkey = vi.fn(() => Promise.resolve());
    form(["webauthn", "backup_code"], passkey);
    await flushPromises();
    expect(passkey).toHaveBeenCalledOnce();
  });

  it("stays quietly after a cancelled start and reports a cancel after a click", async () => {
    const passkey = vi.fn(() => Promise.reject(new WebauthnError("cancelled")));
    const wrapper = form(["webauthn", "backup_code"], passkey);
    await flushPromises();
    expect(passkey).toHaveBeenCalledOnce();
    const button = wrapper.get("[data-test=passkey-login]");
    expect(button.attributes("disabled")).toBeUndefined();
    expect(wrapper.text()).not.toContain("Abgebrochen");
    // The backup code stays reachable.
    expect(wrapper.find("[data-test=use-backup-code]").exists()).toBe(true);

    await button.trigger("click");
    await flushPromises();
    expect(passkey).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("Abgebrochen");
  });

  it("reports other failures of the start", async () => {
    const passkey = vi.fn(() => Promise.reject(new WebauthnError("failed")));
    const wrapper = form(["webauthn"], passkey);
    await flushPromises();
    expect(wrapper.text()).toContain(
      "Der Passkey konnte nicht verwendet werden.",
    );
  });

  it("leaves a preselected TOTP alone and starts the passkey when chosen", async () => {
    const passkey = vi.fn(() => Promise.resolve());
    const wrapper = form(["totp", "webauthn", "backup_code"], passkey);
    await flushPromises();
    expect(passkey).not.toHaveBeenCalled();
    expect(wrapper.find("[data-test=totp-code]").exists()).toBe(true);
    await wrapper.get("[data-test=use-passkey]").trigger("click");
    await flushPromises();
    expect(passkey).toHaveBeenCalledOnce();
  });
});
