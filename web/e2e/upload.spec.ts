import { randomInt, randomUUID } from "node:crypto";
import { expect, test as base, type Page } from "@playwright/test";

import { deleteUser, hasRecord, hasStoredFiles } from "./database";

const test = base.extend<{ newUser: () => Promise<Page> }>({
  /** Signs up a new person in a browser window of their own. */
  newUser: async ({ browser }, provide) => {
    const emails: string[] = [];
    await provide(async () => {
      const context = await browser.newContext();
      // Sign-ups are limited per address, and all come from this computer. The
      // engine must not get this header, because its CORS rules refuse it.
      const address = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
      await context.route("**/api/auth/**", (route, request) =>
        route.continue({
          headers: { ...request.headers(), "x-forwarded-for": address },
        }),
      );
      const page = await context.newPage();
      const email = `e2e-upload-${randomUUID()}@example.com`;
      emails.push(email);

      await page.goto("/signup");
      await page.getByLabel("Name").fill("Test Person");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill("a-long-password");
      await page.getByRole("button", { name: "Sign up" }).click();
      await expect(page).toHaveURL("/reports");
      return page;
    });
    for (const email of emails) await deleteUser(email);
  },
});

const smallOrders = "../fixtures/small-orders.csv";

async function choose(
  page: Page,
  file: string | { name: string; text: string },
) {
  const input = page.getByLabel("Upload CSV");
  // It is off until the page can handle a file.
  await expect(input).toBeEnabled();
  await input.setInputFiles(
    typeof file === "string"
      ? file
      : {
          name: file.name,
          mimeType: "text/csv",
          buffer: Buffer.from(file.text),
        },
  );
}

/** Waits for the next upload to start, and gives the id of its file. */
async function nextUpload(page: Page) {
  const request = await page.waitForRequest("**/datasets/*/original");
  return new URL(request.url()).pathname.split("/")[2]!;
}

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

test("a report can be deleted from its page and from the list", async ({
  newUser,
}) => {
  const page = await newUser();
  const dialog = page.getByRole("alertdialog");
  const heading = page.getByRole("heading", { name: "Your reports" });
  const upload = async () => {
    await choose(page, smallOrders);
    await expect(page.getByText("85 out of 100")).toBeVisible();
    return page.url().split("/").at(-1)!;
  };

  const first = await upload();
  await page.getByRole("button", { name: "Delete report" }).click();
  await expect(dialog).toContainText("small-orders.csv");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(hasStoredFiles(first)).toBe(true);

  await page.getByRole("button", { name: "Delete report" }).click();
  await dialog.getByRole("button", { name: "Delete report" }).click();
  await expect(page).toHaveURL("/reports");
  await expect(page.getByText("You have no reports yet.")).toBeVisible();
  expect(hasStoredFiles(first)).toBe(false);
  expect((await page.request.get(`/reports/${first}`)).status()).toBe(404);

  // From the list, with only the keyboard.
  const second = await upload();
  await page.getByRole("link", { name: "Your reports" }).click();
  await page.getByRole("button", { name: "Delete small-orders.csv" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("You have no reports yet.")).toBeVisible();
  await expect(heading).toBeFocused();
  expect(hasStoredFiles(second)).toBe(false);
});

test("an upload shows its progress and can be cancelled", async ({
  newUser,
}) => {
  const page = await newUser();
  const network = await page.context().newCDPSession(page);
  const limitUpload = (bytesPerSecond: number) =>
    network.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: bytesPerSecond,
    });

  // Slow enough to take about 20 seconds, so there is time to cancel.
  await limitUpload(500_000);
  const started = nextUpload(page);
  await choose(page, {
    name: "big.csv",
    text: "a,b\n" + "1,2\n".repeat(2.5e6),
  });
  await expect(page.getByText("Uploading big.csv")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    /^[1-9]\d?$/,
  );
  const id = await started;
  expect(hasStoredFiles(id)).toBe(true);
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
