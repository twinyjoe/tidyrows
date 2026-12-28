import { expect, test } from "@playwright/test";

test("a visitor opens the sample report and looks into a problem", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the sample" }).click();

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

test("the report fits the screen", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("87 out of 100")).toBeVisible();

  const extraWidth = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extraWidth).toBe(0);
});
