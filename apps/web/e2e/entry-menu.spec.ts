/**
 * The context menu of an entry in the list: edit and delete, in the
 * recycle bin restore and delete for good; by right click and by
 * keyboard, for a selection too.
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

test("edits, deletes and restores from the menu of an entry", async ({
  page,
}) => {
  const account = await createAccountWithVault("entrymenu");
  const { device, vaultId } = account;
  for (const title of ["Mail", "Shop", "Bank"])
    await nodeEntry(device, vaultId, rootOf(device, vaultId), { title });
  await loginViaUi(page, account);
  await openVault(page, "Persönlich");

  // Right click: the entry becomes the selection.
  await entryRow(page, "Shop").click({ button: "right" });
  const menu = page.getByTestId("context-menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Bearbeiten",
    "Löschen",
  ]);
  await expect(entryRow(page, "Shop")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");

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

  // In the recycle bin: restore, or delete for good after asking.
  await treeRow(page, "Papierkorb").click();
  await entryRow(page, "Mail").click({ button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Wiederherstellen",
    "Bearbeiten",
    "Endgültig löschen",
  ]);
  await page.getByTestId("menu-restore").click();
  await expect(page.getByTestId("entry-row")).toHaveCount(1);
  await entryRow(page, "Shop").click({ button: "right" });
  await page.getByTestId("menu-delete").click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("entry-row")).toHaveCount(0);
  await openVault(page, "Persönlich");
  await expect(page.getByTestId("entry-row")).toHaveCount(2);
  await expect(entryRow(page, "Mail")).toBeVisible();
});
