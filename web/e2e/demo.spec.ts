import { expect, test } from "@playwright/test";

import { downloadWithPreview, sleepingEngine } from "./fixtures";

test("a visitor opens the sample report and looks into a problem", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the sample" }).first().click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "orders.csv",
  );
  await expect(page.getByText("200 rows, 8 columns")).toBeVisible();
  await expect(page.getByText("87 out of 100")).toBeVisible();
  await expect(page.getByText("Needs some cleaning")).toBeVisible();

  // Following a problem to its column opens that column's details.
  const unusualPrice = page.getByRole("cell", { name: "450.00" });
  await expect(unusualPrice).toBeHidden();
  await page
    .getByRole("listitem")
    .filter({ hasText: "Unusual values worth checking" })
    .getByRole("link", { name: "unit_price" })
    .click();
  await expect(unusualPrice).toBeVisible();
});

test("the home page shows the same numbers as the sample report", async ({
  page,
}) => {
  await page.goto("/");
  const card = page.getByRole("region", { name: "orders.csv" });
  const score = await card.getByText("out of 100").textContent();
  const label = await card.getByText("Needs some cleaning").textContent();
  const size = await card.getByText(/^\d+ rows, \d+ columns$/).textContent();
  const problems = await card.getByRole("listitem").allTextContents();
  expect(problems).toHaveLength(4);

  await card.getByRole("link", { name: "See the full report" }).click();
  const region = (name: string) => page.getByRole("region", { name });
  await expect(region("Quality score")).toContainText(score!);
  await expect(region("Quality score")).toContainText(label!);
  await expect(page.getByText(size!)).toBeVisible();
  // The same problems in the same order.
  await expect(
    region("Problems").getByRole("heading", { level: 3 }),
  ).toHaveText(problems);
});

test("a column shows its chart, with the same numbers in a table", async ({
  page,
}) => {
  await page.goto("/demo");
  await page
    .getByRole("rowheader", { name: "quantity" })
    .getByRole("link")
    .click();
  const details = page.locator("#column-6");
  const bars = details.locator(".recharts-bar-rectangle");
  await expect(bars).toHaveCount(4);

  // The first bar is the orders of one item.
  await bars.first().hover();
  await expect(details.locator(".recharts-tooltip-wrapper")).toContainText(
    /1\s*Cells\s*60/,
  );
  await details.getByText("Show as a table").click();
  await expect(details.getByRole("row", { name: "1 60" })).toBeVisible();
  await expect(details.getByText("4 above")).toBeVisible();

  // Closed columns do not draw anything.
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(4);
});

test("the report fits the screen", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("87 out of 100")).toBeVisible();

  const extraWidth = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extraWidth).toBe(0);
});

test("a visitor cleans the sample and downloads it", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("link", { name: "Clean this file" }).click();
  await expect(
    page.getByRole("heading", { name: "Clean orders.csv" }),
  ).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);

  const fixes = page.getByRole("group", { name: "Fixes" });
  await fixes.getByText("order_date").click();
  await page.getByLabel("Write dates as YYYY-MM-DD").check();
  await page.getByLabel("Day first").check();
  await fixes.getByText("quantity").click();
  await page.getByLabel("Write number words as digits").check();
  await page.getByRole("button", { name: "Preview the result" }).click();
  await expect(page.getByText("The clean file is ready.")).toBeVisible();

  // The preview shows the first 100 rows below the column names.
  const { name, lines, shown } = await downloadWithPreview(page);
  expect(name).toBe("orders-clean.csv");
  expect(lines.join("\n")).not.toContain(",two,");
  expect(shown).toHaveLength(101);
  expect(shown).toEqual(lines.slice(0, 101));
  await expect(
    page.getByText(`The clean file has ${lines.length - 1} rows.`),
  ).toBeVisible();

  await page.getByLabel("Remove extra spaces").uncheck();
  await expect(
    page.getByRole("button", { name: "Download clean file" }),
  ).toBeDisabled();
});

test("the home page wakes the engine before it is needed", async ({ page }) => {
  const asked = page.waitForRequest("**/api/health");
  await page.goto("/");
  await asked;
});

test("cleaning the sample waits for a sleeping engine", async ({ page }) => {
  await page.goto("/demo/clean");
  const wakeUp = await sleepingEngine(page);
  await page.getByRole("button", { name: "Preview the result" }).click();
  await wakeUp();
  await expect(page.getByText("The clean file is ready.")).toBeVisible();
});
