import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

import {
  countCleanRuns,
  hasRecord,
  hasStoredFiles,
  readOriginal,
} from "./database";
import {
  catchNextAction,
  choose,
  downloadWithPreview,
  sleepingEngine,
  smallOrders,
  test,
} from "./fixtures";

/** Opens the page for cleaning a new upload, and gives the id of the file. */
async function openCleaning(
  page: Page,
  file: Parameters<typeof choose>[1] = smallOrders,
) {
  await choose(page, file);
  await page.getByRole("link", { name: "Clean this file" }).click();
  await expect(page).toHaveURL(/\/clean$/);
  return page.url().split("/").at(-2)!;
}

const ready = "The clean file is ready.";

test("the owner chooses fixes and answers the question about dates", async ({
  newUser,
}) => {
  const owner = await newUser();
  await openCleaning(owner);
  await expect(
    owner.getByRole("heading", { name: "Clean small-orders.csv" }),
  ).toBeVisible();

  await owner.getByText("ordered_on").click();
  await owner.getByLabel("Write dates as YYYY-MM-DD").check();
  const question = owner.getByRole("group", {
    name: "How should a date such as 03/04/2026 be read?",
  });
  await expect(question.getByRole("radio", { checked: true })).toHaveCount(0);

  // Nothing starts before the answer, also with the column closed again.
  await owner.getByText("ordered_on").click();
  await expect(question).toBeHidden();
  await owner.getByRole("button", { name: "Preview the result" }).click();
  await expect(question).toBeFocused();
  await expect(owner.getByText("One question is still open")).toBeVisible();
  await question.getByLabel("Day first").check();

  await owner.getByText("amount").click();
  await owner.getByLabel("Write money as plain numbers").check();
  await owner.getByLabel("Unusual values").selectOption("cap");
  await owner.getByRole("button", { name: "Preview the result" }).click();
  await expect(
    owner.getByText("6 cells changed and 1 row removed."),
  ).toBeVisible();

  // A changed cell shows its old value.
  const preview = owner.getByRole("region", { name: "Rows of the clean file" });
  await preview.getByRole("button", { name: "2026-04-03 (changed)" }).click();
  await expect(owner.getByText("Before: 03/04/2026")).toBeVisible();
  await owner.keyboard.press("Escape");
  await expect(owner.getByText("Before: 03/04/2026")).toBeHidden();

  const { name, lines, shown } = await downloadWithPreview(owner);
  expect(name).toBe("small-orders-clean.csv");
  expect(shown).toEqual(lines);
  expect(lines[3]).toBe("003,2026-04-03,11,20,Riverside,");

  // Another choice makes the preview old, and turning it back does not.
  const download = owner.getByRole("button", { name: "Download clean file" });
  await owner.getByLabel("Remove duplicate rows").uncheck();
  await expect(download).toBeDisabled();
  await expect(owner.getByText("This preview is out of date")).toBeVisible();
  await owner.getByLabel("Remove duplicate rows").check();
  await expect(download).toBeEnabled();

  // The choices are still there after a reload.
  await owner.reload();
  await expect(owner.getByText("2 fixes on")).toBeVisible();
  await expect(download).toBeEnabled();
  const fixes = owner.getByRole("group", { name: "Fixes" });
  await fixes.getByText("ordered_on").click();
  await expect(question.getByLabel("Day first")).toBeChecked();
});

test("the preview and the download wait for a sleeping engine", async ({
  newUser,
}) => {
  const page = await newUser();
  await openCleaning(page);

  const wakeForPreview = await sleepingEngine(page);
  await page.getByRole("button", { name: "Preview the result" }).click();
  await wakeForPreview();
  await expect(page.getByText(ready)).toBeVisible();

  const wakeForDownload = await sleepingEngine(page);
  const downloaded = downloadWithPreview(page);
  await wakeForDownload();
  expect((await downloaded).name).toBe("small-orders-clean.csv");
});

test("dates in mixed orders follow the answer of the user", async ({
  newUser,
}) => {
  const page = await newUser();
  const text =
    "id,day\n001,25/09/2026\n002,09/26/2026\n003,03/04/2026\n004,27/09/2026\n";
  const id = await openCleaning(page, { name: "mixed.csv", text });

  const fixes = page.getByRole("group", { name: "Fixes" });
  await fixes.getByText("day", { exact: true }).click();
  await page.getByLabel("Write dates as YYYY-MM-DD").check();
  // The clear dates in both orders help to decide.
  await expect(fixes.getByText("1 date here has two readings.")).toContainText(
    /2 with the day first.* 1 with the month first/,
  );

  await page.getByLabel("Month first").check();
  await page.getByRole("button", { name: "Preview the result" }).click();
  await expect(page.getByText("4 cells changed")).toBeVisible();
  const monthFirst = await downloadWithPreview(page);
  expect(monthFirst.shown).toEqual(monthFirst.lines);
  expect(monthFirst.lines).toEqual([
    "id,day",
    "001,2026-09-25",
    "002,2026-09-26",
    "003,2026-03-04",
    "004,2026-09-27",
  ]);

  // Without an order, only the clear dates change.
  await page.getByLabel("Leave these dates as they are").check();
  await page.getByRole("button", { name: "Update preview" }).click();
  await expect(page.getByText("3 cells changed")).toBeVisible();
  await expect(
    page.getByText("1 date with two readings stays as it was."),
  ).toBeVisible();
  const kept = await downloadWithPreview(page);
  expect(kept.shown).toEqual(kept.lines);
  expect(kept.lines[3]).toBe("003,03/04/2026");

  expect((await readOriginal(id)).toString()).toBe(text);
});

test("cleaning keeps the original, and deleting the report removes everything", async ({
  newUser,
}) => {
  const page = await newUser();
  const id = await openCleaning(page);
  await page.getByRole("button", { name: "Preview the result" }).click();
  await expect(page.getByText(ready)).toBeVisible();
  // Byte for byte.
  const original = await readFile(smallOrders);
  expect(original.equals(await readOriginal(id))).toBe(true);
  expect(await countCleanRuns(id)).toBe(1);

  await page.getByRole("link", { name: "Back to the report" }).click();
  await page.getByRole("button", { name: "Delete report" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete report" })
    .click();
  await expect(page).toHaveURL("/reports");
  expect(hasStoredFiles(id)).toBe(false);
  expect(await hasRecord(id)).toBe(false);
  expect(await countCleanRuns(id)).toBe(0);
});

test("a stranger cannot clean or download by sending the owner's requests", async ({
  newUser,
}) => {
  const owner = await newUser();
  const stranger = await newUser();
  const id = await openCleaning(owner);

  const cleaning = await catchNextAction(owner);
  await owner.getByRole("button", { name: "Preview the result" }).click();
  await expect(owner.getByText("That did not work.")).toBeVisible();
  await cleaning.sendAs(stranger);
  expect(await countCleanRuns(id)).toBe(0);
  // The same request works for the owner, so it was a real one.
  await cleaning.sendAs(owner);
  expect(await countCleanRuns(id)).toBe(1);

  await owner.reload();
  await expect(owner.getByText(ready)).toBeVisible();
  const download = await catchNextAction(owner);
  await owner.getByRole("button", { name: "Download clean file" }).click();
  await expect(owner.getByText("The download did not work.")).toBeVisible();
  // Without the token in this answer, the engine gives nothing.
  const refused = await download.sendAs(stranger);
  expect(await refused.text()).not.toContain('"token"');
  const allowed = await download.sendAs(owner);
  expect(await allowed.text()).toContain('"token"');
});

test("a stranger cannot open the page for cleaning a file", async ({
  newUser,
}) => {
  const owner = await newUser();
  await openCleaning(owner);

  const stranger = await newUser();
  const response = await stranger.goto(owner.url());
  expect(response?.status()).toBe(404);
  await expect(stranger.getByText("small-orders.csv")).toHaveCount(0);
});
