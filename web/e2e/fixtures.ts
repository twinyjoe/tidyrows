import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test as base, type Page } from "@playwright/test";

import { deleteUser } from "./database";

export const password = "a-long-password";

export const test = base.extend<{ newUser: () => Promise<Page> }>({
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
      const email = `e2e-${randomUUID()}@example.com`;
      emails.push(email);

      await page.goto("/signup");
      await page.getByLabel("Name").fill("Test Person");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign up" }).click();
      await expect(page).toHaveURL("/reports");
      return page;
    });
    for (const email of emails) await deleteUser(email);
  },
});

export const smallOrders = "../fixtures/small-orders.csv";

export async function choose(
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
export async function nextUpload(page: Page) {
  const request = await page.waitForRequest("**/datasets/*/original");
  return new URL(request.url()).pathname.split("/")[2]!;
}

const waking = "Waking up the checker. This can take a minute.";

/**
 * Lets the web app say that the engine is asleep. Gives a function that waits
 * until the page says so, and then lets the engine wake up.
 */
export async function sleepingEngine(page: Page) {
  let engine = "down";
  await page.route("**/api/health", (route) =>
    route.fulfill({ status: 503, json: { engine } }),
  );
  return async () => {
    await expect(page.getByText(waking)).toBeVisible();
    engine = "up";
    await expect(page.getByText(waking)).toBeHidden();
  };
}

/** At 500 KB a second, this takes about 20 seconds to send. */
export const bigFile = {
  name: "big.csv",
  text: "a,b\n" + "1,2\n".repeat(2.5e6),
};

/** Gives a function that sets the upload speed of a page. -1 is no limit. */
export async function uploadLimiter(page: Page) {
  const network = await page.context().newCDPSession(page);
  return (bytesPerSecond: number) =>
    network.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: bytesPerSecond,
    });
}

/** Downloads the clean file. Gives its lines, and those the preview shows. */
export async function downloadWithPreview(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download clean file" }).click();
  const file = await downloading;
  const text = await readFile(await file.path(), "utf8");

  const table = page.getByRole("region", { name: "Rows of the clean file" });
  const shown = await table.getByRole("row").evaluateAll((rows) =>
    rows.map((row) =>
      [...row.children]
        // The first one is the row number.
        .slice(1)
        // The preview says "Blank" where a value is gone.
        .map((cell) => cell.textContent.replace(/(^Blank)? \(changed\)$/, ""))
        .join(","),
    ),
  );
  const lines = text.trimEnd().split("\n");
  return { name: file.suggestedFilename(), lines, shown };
}

/**
 * Stops the next request that a button sends to the web app, before it reaches
 * the server. Anyone can then send the same request with their own login.
 */
export async function catchNextAction(page: Page) {
  const caught = {
    request: undefined as
      | { url: string; headers: Record<string, string>; data: string }
      | undefined,
    sendAs(sender: Page) {
      if (!caught.request) throw new Error("No request was caught.");
      const { url, ...options } = caught.request;
      return sender.request.post(url, { ...options, maxRedirects: 0 });
    },
  };
  await page.route("**/reports/**", async (route, request) => {
    if (request.method() !== "POST" || caught.request) return route.continue();
    const { cookie, ...headers } = await request.allHeaders();
    expect(cookie).toBeTruthy();
    // Names such as ":path" belong to the connection, not to the request.
    const sendable = Object.entries(headers).filter(
      ([name]) => !name.startsWith(":") && name !== "content-length",
    );
    caught.request = {
      url: request.url(),
      headers: Object.fromEntries(sendable),
      data: request.postData() ?? "",
    };
    await route.abort();
  });
  return caught;
}
