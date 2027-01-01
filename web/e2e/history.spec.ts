import { expect, type Page } from "@playwright/test";

import {
  expireFile,
  hasRecord,
  hasStoredFiles,
  lockStoredFiles,
  makeOlder,
} from "./database";
import {
  bigFile,
  catchNextAction,
  choose,
  nextUpload,
  password,
  smallOrders,
  test,
  uploadLimiter,
} from "./fixtures";

/** Uploads the small file, waits for its report and gives its id. */
async function uploadReport(page: Page) {
  await choose(page, smallOrders);
  await expect(page.getByText("85 out of 100")).toBeVisible();
  return page.url().split("/").at(-1)!;
}

const noReports = "You have no reports yet.";

test("someone who leaves and comes back finds their report", async ({
  newUser,
}) => {
  const page = await newUser();
  const email = await page.getByText("@example.com").innerText();
  await uploadReport(page);

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();

  await page.getByRole("link", { name: "small-orders.csv" }).click();
  await expect(page.getByText("85 out of 100")).toBeVisible();
});

test("a report can be deleted from its page and from the list", async ({
  newUser,
}) => {
  const page = await newUser();
  const dialog = page.getByRole("alertdialog");
  const heading = page.getByRole("heading", { name: "Your reports" });
  const first = await uploadReport(page);
  await page.getByRole("button", { name: "Delete report" }).click();
  await expect(dialog).toContainText("small-orders.csv");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(hasStoredFiles(first)).toBe(true);

  await page.getByRole("button", { name: "Delete report" }).click();
  await dialog.getByRole("button", { name: "Delete report" }).click();
  await expect(page).toHaveURL("/reports");
  await expect(page.getByText(noReports)).toBeVisible();
  expect(hasStoredFiles(first)).toBe(false);
  expect((await page.request.get(`/reports/${first}`)).status()).toBe(404);

  // From the list, with only the keyboard.
  const second = await uploadReport(page);
  await page.getByRole("link", { name: "Your reports" }).click();
  await page.getByRole("button", { name: "Delete small-orders.csv" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText(noReports)).toBeVisible();
  await expect(heading).toBeFocused();
  expect(hasStoredFiles(second)).toBe(false);
});

test("a stranger cannot delete a report by sending the owner's request", async ({
  newUser,
}) => {
  const owner = await newUser();
  const id = await uploadReport(owner);
  const caught = await catchNextAction(owner);
  await owner.getByRole("button", { name: "Delete report" }).click();
  const dialog = owner.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Delete report" }).click();
  await expect(dialog.getByRole("alert")).toContainText("That did not work.");
  expect(caught.request?.data).toContain(id);

  await caught.sendAs(await newUser());
  expect(await hasRecord(id)).toBe(true);
  expect(hasStoredFiles(id)).toBe(true);

  // The same request works for the owner, so it was a real one.
  await caught.sendAs(owner);
  expect(await hasRecord(id)).toBe(false);
  expect(hasStoredFiles(id)).toBe(false);
});

test("a report stays in the list until its files are really gone", async ({
  newUser,
}) => {
  const page = await newUser();
  const id = await uploadReport(page);
  const unlock = await lockStoredFiles(id);
  try {
    await page.getByRole("button", { name: "Delete report" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete report" })
      .click();
    const row = page.getByRole("row").filter({ hasText: "small-orders.csv" });
    await expect(row).toContainText("Being deleted");
    await expect(row.getByRole("link")).toHaveCount(0);
    await expect(row.getByRole("button")).toHaveCount(0);
    expect((await page.request.get(`/reports/${id}`)).status()).toBe(404);
  } finally {
    await unlock();
  }

  // The next visit finishes it.
  await page.reload();
  await expect(page.getByText(noReports)).toBeVisible();
  expect(await hasRecord(id)).toBe(false);
  expect(hasStoredFiles(id)).toBe(false);
});

test("an upload that ended with its tab is removed after a day", async ({
  newUser,
}) => {
  const page = await newUser();
  const context = page.context();
  const limitUpload = await uploadLimiter(page);
  await limitUpload(500_000);
  const started = nextUpload(page);
  await choose(page, bigFile);
  const id = await started;
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    /^[1-9]\d?$/,
  );
  await page.close();

  const later = await context.newPage();
  await later.goto("/reports");
  await expect(later.getByText(noReports)).toBeVisible();
  expect(await hasRecord(id)).toBe(true);

  await makeOlder(id, 25);
  await later.reload();
  await expect(later.getByText(noReports)).toBeVisible();
  expect(await hasRecord(id)).toBe(false);
  expect(hasStoredFiles(id)).toBe(false);
});

// The cleanup itself looks at the files of every account, and this database also
// holds those of your own server. So no browser test may ever start it.
test("a stranger cannot start the daily cleanup", async ({ request }) => {
  const address = "/api/daily-cleanup";
  expect((await request.post(address)).status()).toBe(401);
  const headers = { authorization: "Bearer a-wrong-guess" };
  expect((await request.post(address, { headers })).status()).toBe(401);
});

test("a report stays after its file was deleted", async ({ newUser }) => {
  const page = await newUser();
  const id = await uploadReport(page);
  const clean = page.getByRole("link", { name: "Clean this file" });
  const again = page.getByRole("link", { name: "Upload it again" });
  await expect(page.getByText("is deleted 30 days after")).toBeVisible();
  await expect(clean).toBeVisible();

  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = page.getByLabel("Link to this report");
  const shared = await link.inputValue();

  await expireFile(id);
  await page.reload();
  await expect(page.getByText("85 out of 100")).toBeVisible();
  await expect(page.getByText("The file is no longer here")).toBeVisible();
  await expect(clean).toHaveCount(0);
  await page.goto(shared);
  await expect(page.getByText("85 out of 100")).toBeVisible();

  await page.goto(`/reports/${id}/clean`);
  await expect(page.getByText("This file is no longer here")).toBeVisible();
  await expect(page.getByRole("button", { name: /preview/i })).toHaveCount(0);
  await again.click();

  const row = page.getByRole("row").filter({ hasText: "small-orders.csv" });
  await expect(row).toContainText("85");
  await row.getByRole("button", { name: "Delete small-orders.csv" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete report" })
    .click();
  await expect(page.getByText(noReports)).toBeVisible();
  expect(await hasRecord(id)).toBe(false);
});

test("the list and an open chart fit the screen", async ({ newUser }) => {
  const page = await newUser();
  const extraWidth = () =>
    page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });

  await uploadReport(page);
  await page.getByRole("rowheader", { name: "city" }).getByRole("link").click();
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(4);
  expect(await extraWidth()).toBe(0);

  await page.getByRole("link", { name: "Your reports" }).click();
  const deleteButton = { name: "Delete small-orders.csv" };
  await expect(page.getByRole("button", deleteButton)).toBeVisible();
  expect(await extraWidth()).toBe(0);
});
