import { expect, type Page } from "@playwright/test";

import { listShareLinks } from "./database";
import { catchNextAction, choose, smallOrders, test } from "./fixtures";

/** Uploads the small file, waits for its report and gives its id. */
async function uploadReport(page: Page) {
  await choose(page, smallOrders);
  await expect(page.getByText("85 out of 100")).toBeVisible();
  return page.url().split("/").at(-1)!;
}

test("the owner can create a link, copy it and turn it off", async ({
  newUser,
}) => {
  const page = await newUser();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const id = await uploadReport(page);
  const dialog = page.getByRole("dialog");
  const link = dialog.getByLabel("Link to this report");
  const create = dialog.getByRole("button", { name: "Create link" });
  const copy = dialog.getByRole("button", { name: "Copy link" });
  const status = dialog.getByRole("status");

  // Opening the dialog alone shares nothing.
  await page.getByRole("button", { name: "Share" }).click();
  await expect(dialog).toContainText("column names");
  await expect(create).toBeVisible();
  expect(await listShareLinks(id)).toEqual([]);

  // With only the keyboard.
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("The link is ready.");
  await expect(copy).toBeFocused();
  const [first] = await listShareLinks(id);
  await expect(link).toHaveValue(`http://localhost:3100/s/${first!.token}`);
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Link copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await link.inputValue());

  // A later visit shows the same link.
  await page.reload();
  await page.getByRole("button", { name: "Share" }).click();
  await expect(link).toHaveValue(copied);

  await dialog.getByRole("button", { name: "Turn off link" }).click();
  await expect(status).toHaveText("The link is turned off.");
  await expect(create).toBeFocused();
  await expect(link).toBeHidden();
  expect(await listShareLinks(id)).toEqual([{ ...first, works: false }]);

  await create.click();
  await expect(link).toBeVisible();
  expect(await link.inputValue()).not.toBe(copied);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a link opens the report without an account until it is turned off", async ({
  newUser,
  page: visitor,
}) => {
  const errors: string[] = [];
  visitor.on("pageerror", (error) => errors.push(error.message));
  visitor.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const owner = await newUser();
  const id = await uploadReport(owner);
  await owner.getByRole("button", { name: "Share" }).click();
  const dialog = owner.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create link" }).click();
  const address = await dialog.getByLabel("Link to this report").inputValue();

  const response = await visitor.goto(address);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  await expect(visitor.getByText("85 out of 100")).toBeVisible();
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  // All that the browser received, not only what it shows.
  const source = await response!.text();
  expect(source).toContain("ordered_on");
  for (const hidden of [id, "small-orders", "Riverside", "2026-09", "N/A"]) {
    expect(source).not.toContain(hidden);
  }

  const chart = visitor.locator("[data-chart]");
  await expect(chart.locator(".recharts-bar-rectangle path")).not.toHaveCount(
    0,
  );
  await chart.locator(".recharts-bar-rectangle path").first().hover();
  await expect(chart).toContainText("Unusual");
  // Recharts sets its own grey, which is too faint in dark mode.
  await expect(
    chart.locator(".recharts-cartesian-axis-tick-value").first(),
  ).not.toHaveCSS("fill", "rgb(102, 102, 102)");
  const extraWidth = await visitor.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extraWidth).toBe(0);
  expect(errors).toEqual([]);

  await dialog.getByRole("button", { name: "Turn off link" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "The link is turned off.",
  );
  expect((await visitor.reload())?.status()).toBe(404);
  await expect(visitor.getByText("This report is not available")).toBeVisible();
  // The answer is the same for a link that never existed.
  const unknown = await visitor.goto(`/s/${"a".repeat(43)}`);
  expect(unknown?.status()).toBe(404);
  await expect(visitor.getByText("This report is not available")).toBeVisible();
});

test("a stranger cannot share a report by sending the owner's request", async ({
  newUser,
}) => {
  const owner = await newUser();
  const id = await uploadReport(owner);
  const caught = await catchNextAction(owner);
  await owner.getByRole("button", { name: "Share" }).click();
  const dialog = owner.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog.getByRole("alert")).toContainText("That did not work.");
  expect(caught.request?.data).toContain(id);

  await caught.sendAs(await newUser());
  expect(await listShareLinks(id)).toEqual([]);

  // The same request works for the owner, so it was a real one.
  await caught.sendAs(owner);
  expect(await listShareLinks(id)).toHaveLength(1);
});
