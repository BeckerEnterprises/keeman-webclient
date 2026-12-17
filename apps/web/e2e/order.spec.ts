/**
 * Manual order and sections in the list of a group: the column "No.",
 * moving by drag and drop and Alt+arrows only in that order, sections
 * as headings that keep their entries, dissolving, new entries in a
 * section, and another device seeing all of it.
 */
import type { Locator, Page } from "@playwright/test";
import {
  createAccountWithVault,
  entryRow,
  loginViaUi,
  nodeEntry,
  nodeGroup,
  openVault,
  treeRow,
  type TestAccount,
} from "./helpers";
import { expect, test } from "./fixtures";

const rows = (page: Page) =>
  page.locator("[data-test=entry-row], [data-test=section-row]");

/** Titles of the list, headings as `[name]`. */
async function listing(page: Page): Promise<string[]> {
  return rows(page).evaluateAll((elements) =>
    elements.map((element) =>
      element.getAttribute("data-test") === "section-row"
        ? `[${element.querySelector("[data-test=section-name]")?.textContent.trim() ?? ""}]`
        : (element
            .querySelector("[data-test=entry-title]")
            ?.textContent.trim() ?? ""),
    ),
  );
}

async function expectListing(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => listing(page)).toEqual(expected);
}

/** Drags `source` onto the upper or lower edge of `target`. */
async function dragOnto(
  source: Locator,
  target: Locator,
  where: "top" | "bottom" | "middle",
): Promise<void> {
  const box = await target.boundingBox();
  const height = box?.height ?? 30;
  const y =
    where === "top"
      ? height * 0.15
      : where === "bottom"
        ? height * 0.85
        : height / 2;
  await source.dragTo(target, { targetPosition: { x: 60, y } });
}

async function setup(prefix: string) {
  const account = await createAccountWithVault(prefix);
  const { device, vaultId } = account;
  const group = await nodeGroup(device, vaultId, "Smart Home");
  for (const title of ["A", "B", "C", "D"])
    await nodeEntry(device, vaultId, group, { title });
  return { account, group };
}

async function open(page: Page, account: TestAccount): Promise<void> {
  await loginViaUi(page, account);
  await openVault(page, "Persönlich");
  await treeRow(page, "Smart Home").click();
}

test.describe("manual order", () => {
  test("numbers entries and moves them by drag and drop and Alt+arrows", async ({
    page,
  }) => {
    const { account, group } = await setup("order");
    await open(page, account);
    await expectListing(page, ["A", "B", "C", "D"]);
    await expect(page.getByTestId("entry-position")).toHaveText([
      "1",
      "2",
      "3",
      "4",
    ]);
    await expect(page.getByTestId("sort-position")).toBeVisible();

    // D before B, then C after A.
    await dragOnto(entryRow(page, "D"), entryRow(page, "B"), "top");
    await expectListing(page, ["A", "D", "B", "C"]);
    await dragOnto(entryRow(page, "C"), entryRow(page, "A"), "bottom");
    await expectListing(page, ["A", "C", "D", "B"]);
    await expect(page.getByTestId("entry-position")).toHaveText([
      "1",
      "2",
      "3",
      "4",
    ]);

    // Alt+arrows move the selection; several in their order.
    await entryRow(page, "B").click();
    await page.keyboard.press("Alt+ArrowUp");
    await expectListing(page, ["A", "C", "B", "D"]);
    // The row keeps the focus: further presses go on moving it.
    await expect(entryRow(page, "B")).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    await expectListing(page, ["A", "B", "C", "D"]);
    await page.keyboard.press("Alt+ArrowUp");
    await expectListing(page, ["B", "A", "C", "D"]);
    await page.keyboard.press("Alt+ArrowDown");
    await page.keyboard.press("Alt+ArrowDown");
    await expectListing(page, ["A", "C", "B", "D"]);
    await expect(entryRow(page, "B")).toBeFocused();
    await entryRow(page, "C").click();
    await entryRow(page, "B").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Alt+ArrowDown");
    await expectListing(page, ["A", "D", "C", "B"]);

    // Sorted by another column nothing moves.
    await page.getByTestId("sort-title").click();
    await expectListing(page, ["A", "B", "C", "D"]);
    await entryRow(page, "B").click();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByTestId("toast")).toContainText(
      "Zum Verschieben nach Nr. sortieren",
    );
    await dragOnto(entryRow(page, "D"), entryRow(page, "A"), "top");
    await page.getByTestId("sort-position").click();
    await expectListing(page, ["A", "D", "C", "B"]);

    // Another device sees the order.
    await account.device.engine.pull(account.vaultId);
    const view = account.device.engine.snapshot.vaults.find(
      (v) => v.id === account.vaultId,
    );
    const ids = view?.tree.nodes.get(group)?.entries ?? [];
    expect(ids.map((id) => view?.entries.get(id)?.title)).toEqual([
      "A",
      "D",
      "C",
      "B",
    ]);
  });
});

test.describe("sections", () => {
  test("group entries under headings that keep them", async ({ page }) => {
    const { account, group } = await setup("sections");
    await open(page, account);

    // A new section comes at the end.
    await page.getByTestId("new-section").click();
    await page.getByTestId("section-dialog-name").fill("Zugänge");
    await page.getByTestId("section-dialog-save").click();
    await expectListing(page, ["A", "B", "C", "D", "[Zugänge]"]);
    await page.getByTestId("new-section").click();
    await page.getByTestId("section-dialog-save").click();
    await expectListing(page, ["A", "B", "C", "D", "[Zugänge]", "[]"]);

    // Down past a heading: into its section; drop onto a heading too.
    await entryRow(page, "D").click();
    await page.keyboard.press("Alt+ArrowDown");
    await expectListing(page, ["A", "B", "C", "[Zugänge]", "D", "[]"]);
    await dragOnto(
      entryRow(page, "A"),
      page.getByTestId("section-row").nth(1),
      "middle",
    );
    await expectListing(page, ["B", "C", "[Zugänge]", "D", "[]", "A"]);
    await dragOnto(
      entryRow(page, "C"),
      page.getByTestId("section-row").first(),
      "bottom",
    );
    await expectListing(page, ["B", "[Zugänge]", "C", "D", "[]", "A"]);

    // Rename with F2 on the heading; move it up with its entries.
    const heading = page.getByTestId("section-row").first();
    await heading.click();
    await page.keyboard.press("F2");
    await page.getByTestId("section-dialog-name").fill("SSH");
    await page.getByTestId("section-dialog-save").click();
    await expectListing(page, ["B", "[SSH]", "C", "D", "[]", "A"]);
    await page.getByTestId("section-row").nth(1).click({ button: "right" });
    await page.getByTestId("menu-up").click();
    await expectListing(page, ["B", "[]", "A", "[SSH]", "C", "D"]);

    // Sorted by title the headings stay; sorting happens within.
    await page.getByTestId("sort-title").click();
    await page.getByTestId("sort-title").click();
    await expectListing(page, ["B", "[]", "A", "[SSH]", "D", "C"]);
    await page.getByTestId("sort-position").click();

    // A new entry starts in the section of the entry at hand.
    await entryRow(page, "C").click();
    await page.getByTestId("new-entry").click();
    await page.getByTestId("editor-title").fill("E");
    await page.getByTestId("editor-save").click();
    await expectListing(page, ["B", "[]", "A", "[SSH]", "C", "D", "E"]);

    // Dissolving: the entries go to the end of the section above.
    await page.getByTestId("section-row").nth(1).click({ button: "right" });
    await page.getByTestId("menu-dissolve").click();
    await expect(page.getByTestId("confirm-text")).toContainText(
      "kommen ans Ende von „Abschnitt ohne Namen“",
    );
    await page.getByTestId("confirm-yes").click();
    await expectListing(page, ["B", "[]", "A", "C", "D", "E"]);

    // Into another group the section stays behind.
    await entryRow(page, "A").dragTo(treeRow(page, "Persönlich"));
    await expectListing(page, ["B", "[]", "C", "D", "E"]);

    // Another device sees the same.
    await account.device.engine.pull(account.vaultId);
    const view = account.device.engine.snapshot.vaults.find(
      (v) => v.id === account.vaultId,
    );
    const node = view?.tree.nodes.get(group);
    expect(node?.sections.map((s) => s.name)).toEqual([""]);
    expect(
      node?.entries.map(
        (id) =>
          `${view?.entries.get(id)?.title ?? ""}${view?.entries.get(id)?.section ? "*" : ""}`,
      ),
    ).toEqual(["B", "C*", "D*", "E*"]);
  });
});
