/**
 * The context menu of an entry in the list: details, edit, delete,
 * by right click and by keyboard, for a selection too.
 */
import {
  createAccountWithVault,
  entryRow,
  loginViaUi,
  nodeEntry,
  openVault,
  rootOf,
  treeRow,
} from "./helpers";
import { expect, test } from "./fixtures";

test("opens details, the editor and deletes from the menu of an entry", async ({
  page,
}) => {
  const account = await createAccountWithVault("entrymenu");
  const { device, vaultId } = account;
  for (const title of ["Mail", "Shop", "Bank"])
    await nodeEntry(device, vaultId, rootOf(device, vaultId), { title });
  await loginViaUi(page, account);
  await openVault(page, "Persönlich");

  // Right click: details.
  await entryRow(page, "Shop").click({ button: "right" });
  const menu = page.getByTestId("context-menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Details",
    "Bearbeiten",
    "Löschen",
  ]);
  await page.getByTestId("menu-details").click();
  await expect(page.getByTestId("detail-title")).toContainText("Shop");

  // Keyboard: Shift+F10 on the focused row, then edit.
  await entryRow(page, "Mail").click();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.getByTestId("menu-edit").click();
  await expect(page.getByTestId("editor-title")).toHaveValue("Mail");
  await page.getByTestId("editor-cancel").click();

  // Delete acts on the selection the entry belongs to.
  await entryRow(page, "Mail").click();
  await entryRow(page, "Shop").click({ modifiers: ["Control"] });
  await entryRow(page, "Shop").click({ button: "right" });
  await page.getByTestId("menu-delete").click();
  await expect(page.getByTestId("entry-row")).toHaveCount(1);
  await expect(entryRow(page, "Bank")).toBeVisible();

  // In the recycle bin it deletes for good, after asking.
  await treeRow(page, "Papierkorb").click();
  await entryRow(page, "Mail").click({ button: "right" });
  await expect(page.getByTestId("menu-delete")).toHaveText("Endgültig löschen");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});
