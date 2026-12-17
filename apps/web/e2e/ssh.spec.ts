/**
 * SSH access: entered through the editor's SSH section, shown in the
 * detail with the `ssh` command to copy, checked before saving.
 */
import {
  clipboardWrites,
  createAccountWithVault,
  entryRow,
  loginViaUi,
  nodeGroup,
  openVault,
  spyClipboard,
  treeRow,
} from "./helpers";
import { expect, test } from "./fixtures";

test.describe("SSH access", () => {
  test("pastes user@host:port, saves and copies the ssh command", async ({
    page,
    guard,
  }) => {
    const account = await createAccountWithVault("ssh");
    await nodeGroup(account.device, account.vaultId, "Server");
    await spyClipboard(page);
    await loginViaUi(page, account);
    await treeRow(page, "Server").click();
    await page.getByTestId("new-entry").click();
    const editor = page.getByTestId("entry-editor");
    await expect(editor.getByRole("heading")).toHaveText("Neuer Eintrag");
    await editor.getByTestId("editor-title").fill("web01");
    // SSH comes right after General.
    await expect(
      editor.getByTestId("editor-section").locator("option"),
    ).toHaveText(["Allgemein", "SSH", "TOTP", "Felder", "Anhänge", "Icon"]);
    await editor.getByTestId("editor-section").selectOption("ssh");
    const ssh = editor.getByTestId("ssh-tab");
    await expect(ssh.getByTestId("ssh-port")).toHaveValue("22");
    // A real cut and paste: a synthetic paste carries no data in Firefox.
    const path = ssh.getByTestId("ssh-path");
    await path.fill("deploy@web01.example.org:2222");
    await path.press("ControlOrMeta+A");
    await path.press("ControlOrMeta+X");
    await expect(path).toHaveValue("");
    await ssh.getByTestId("ssh-host").press("ControlOrMeta+V");
    await expect(ssh.getByTestId("ssh-host")).toHaveValue("web01.example.org");
    await expect(ssh.getByTestId("ssh-port")).toHaveValue("2222");
    await expect(ssh.getByTestId("ssh-username")).toHaveValue("deploy");
    await ssh.getByTestId("ssh-password").fill("Seepferdchen 7!");
    guard.secrets.push("Seepferdchen 7!");
    await ssh.getByTestId("ssh-path").fill("/var/www");
    // Username and password are those of the entry.
    await editor.getByTestId("editor-section").selectOption("general");
    await expect(editor.getByTestId("editor-username")).toHaveValue("deploy");
    await expect(editor.getByTestId("editor-password")).toHaveValue(
      "Seepferdchen 7!",
    );
    await editor.getByTestId("editor-save").click();

    const detail = page.getByTestId("entry-detail");
    await expect(detail.getByTestId("detail-ssh-target")).toHaveText(
      "deploy@web01.example.org:2222",
    );
    await expect(detail.getByTestId("detail-ssh-path")).toContainText(
      "/var/www",
    );
    await detail.getByTestId("detail-ssh-copy").click();
    await expect
      .poll(() => clipboardWrites(page))
      .toContain(
        `ssh -p 2222 -t -- deploy@web01.example.org 'cd -- /var/www; exec "$SHELL" -l'`,
      );

    // Found by its host; the Node device reads the same access.
    await page.getByTestId("search").fill("web01.example");
    await expect(entryRow(page, "web01")).toBeVisible();
    await account.device.engine.pull(account.vaultId);
    const summary = [
      ...(account.device.engine.snapshot.vaults[0]?.entries.values() ?? []),
    ].find((e) => e.title === "web01");
    expect(
      account.device.engine.entry(account.vaultId, summary?.id ?? "")?.values
        .ssh,
    ).toEqual({
      host: "web01.example.org",
      port: 2222,
      path: "/var/www",
      hostKeys: [],
      privateKey: "",
    });
  });

  test("checks the access before saving", async ({ page }) => {
    const account = await createAccountWithVault("ssh-rules");
    await loginViaUi(page, account);
    await openVault(page, "Persönlich");
    await page.getByTestId("new-entry").click();
    const editor = page.getByTestId("entry-editor");
    await editor.getByTestId("editor-title").fill("falsch");
    await editor.getByTestId("editor-section").selectOption("ssh");
    await editor.getByTestId("ssh-host").fill("-oProxyCommand=x");
    await editor.getByTestId("ssh-port").fill("70000");
    await editor.getByTestId("editor-section").selectOption("general");
    await editor.getByTestId("editor-save").click();
    // Saving switches to the section with the problem.
    await expect(editor.getByTestId("editor-section")).toHaveValue("ssh");
    await expect(editor.getByTestId("ssh-host-problem")).toBeVisible();
    await expect(editor.getByTestId("ssh-port-problem")).toBeVisible();
    await editor.getByTestId("ssh-remove").click();
    await expect(editor.getByTestId("ssh-host")).toHaveValue("");
    await editor.getByTestId("editor-save").click();
    await expect(entryRow(page, "falsch")).toBeVisible();
    await expect(page.getByTestId("detail-ssh")).toHaveCount(0);
  });
});
