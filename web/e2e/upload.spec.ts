import { expect } from "@playwright/test";

import { hasRecord, hasStoredFiles, makeLarger } from "./database";
import {
  bigFile,
  choose,
  nextUpload,
  sleepingEngine,
  smallOrders,
  test,
  uploadLimiter,
} from "./fixtures";

test("only the owner can open the report of an upload", async ({
  newUser,
  page: visitor,
}) => {
  const owner = await newUser();
  await choose(owner, smallOrders);
  await expect(owner).toHaveURL(/\/reports\/.+/);
  await expect(
    owner.getByRole("heading", { name: "small-orders.csv" }),
  ).toBeVisible();
  await expect(owner.getByText("85 out of 100")).toBeVisible();
  await expect(owner.getByText("8 rows, 6 columns")).toBeVisible();

  await owner.reload();
  await expect(owner.getByText("85 out of 100")).toBeVisible();

  // The report can be found again from the list, also with the back button.
  const row = owner.getByRole("row").filter({ hasText: "small-orders.csv" });
  await owner.goBack();
  await expect(row).toContainText("85 Needs some cleaning");
  await owner.goForward();
  await owner.getByRole("link", { name: "Your reports" }).click();
  await expect(row).toContainText("85 Needs some cleaning");
  await row.getByRole("link", { name: "small-orders.csv" }).click();
  await expect(owner.getByText("85 out of 100")).toBeVisible();

  const stranger = await newUser();
  await expect(stranger.getByText("You have no reports yet.")).toBeVisible();
  await expect(stranger.getByText("small-orders.csv")).toBeHidden();
  const answer = await stranger.goto(owner.url());
  expect(answer?.status()).toBe(404);
  await expect(stranger.getByText("small-orders.csv")).toBeHidden();

  await visitor.goto(owner.url());
  await expect(visitor).toHaveURL("/login");
});

test("an upload shows its progress and can be cancelled", async ({
  newUser,
}) => {
  const page = await newUser();
  const limitUpload = await uploadLimiter(page);

  // Slow enough to take about 20 seconds, so there is time to cancel.
  await limitUpload(500_000);
  const started = nextUpload(page);
  await choose(page, bigFile);
  await expect(page.getByText("Uploading big.csv")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    /^[1-9]\d?$/,
  );
  const id = await started;
  // The engine writes the first part once it has 5 MB, about half of this file.
  await expect.poll(() => hasStoredFiles(id)).toBe(true);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Drop a CSV file here")).toBeVisible();
  await expect(page).toHaveURL("/reports");
  // Nothing of it stays behind.
  await expect.poll(() => hasRecord(id)).toBe(false);
  expect(hasStoredFiles(id)).toBe(false);

  await limitUpload(-1);
  await choose(page, smallOrders);
  await expect(page.getByText("85 out of 100")).toBeVisible();
});

test("a lost connection can be tried again", async ({ newUser }) => {
  const page = await newUser();
  await page.route("**/datasets/*/original", (route) => route.abort());
  const started = nextUpload(page);
  await choose(page, smallOrders);
  await expect(page.getByText("The upload stopped")).toBeVisible();
  const id = await started;
  await expect.poll(() => hasRecord(id)).toBe(false);

  await page.unroute("**/datasets/*/original");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("85 out of 100")).toBeVisible();
});

test("an upload waits for a sleeping engine, and can be cancelled", async ({
  newUser,
}) => {
  const page = await newUser();
  let uploads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/original")) uploads += 1;
  });
  const wakeUp = await sleepingEngine(page);

  await choose(page, smallOrders);
  await expect(page.getByText("Waking up the checker.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await choose(page, smallOrders);
  await expect(page.getByText("Waking up the checker.")).toBeVisible();
  expect(uploads).toBe(0);
  await wakeUp();
  await expect(page.getByText("85 out of 100")).toBeVisible();
  expect(uploads).toBeGreaterThan(0);
});

test("a file that cannot be used gets a reason", async ({ newUser }) => {
  const page = await newUser();
  await choose(page, { name: "orders.xlsx", text: "not a table" });
  await expect(page.getByText("This is not a CSV file.")).toBeVisible();
  await expect(page).toHaveURL("/reports");

  await choose(page, { name: "cut.csv", text: "name,city\nAnn,Rome\nBob\n" });
  await expect(page.getByText("Row 3 has 1 value")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeHidden();

  await page.getByRole("link", { name: "Upload another file" }).click();
  await expect(page.getByLabel("Upload CSV")).toBeAttached();
});

test("a file with too many rows gets a reason", async ({ newUser }) => {
  const page = await newUser();
  // Only 4 MB, but more rows than the engine has memory for.
  const text = "a\n" + "1\n".repeat(2_000_001);
  await choose(page, { name: "long.csv", text });
  await expect(
    page.getByText("This file has 2,000,001 rows. The limit is 2,000,000."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeHidden();
});

test("a full account says so before anything is sent", async ({ newUser }) => {
  const page = await newUser();
  const upload = nextUpload(page);
  await choose(page, smallOrders);
  const datasetId = await upload;
  await expect(page.getByText("85 out of 100")).toBeVisible();
  await makeLarger(datasetId, 95 * 1024 * 1024);

  await page.goto("/reports");
  let isSent = false;
  page.on("request", (request) => {
    if (request.url().endsWith("/original")) isSent = true;
  });
  await choose(page, bigFile);
  await expect(page.getByText("your account has 5 MB left")).toBeVisible();
  expect(isSent).toBe(false);

  // A file that fits is still welcome.
  await choose(page, smallOrders);
  await expect(page.getByText("85 out of 100")).toBeVisible();
});
