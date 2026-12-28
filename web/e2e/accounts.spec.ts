import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { deleteUser } from "./database";

const password = "a-long-password";

let email: string;
let visits = 0;

test.beforeEach(async ({ context }, testInfo) => {
  // Login tries are limited per address, and all tests come from this computer.
  const visitor = `192.0.2.${testInfo.workerIndex * 10 + ++visits}`;
  await context.setExtraHTTPHeaders({ "x-forwarded-for": visitor });
  email = `e2e-${testInfo.project.name}-${randomUUID()}@example.com`;
});
test.afterEach(() => deleteUser(email));

test("a visitor signs up, logs out and logs in again", async ({ page }) => {
  // Private pages send visitors to the login page.
  await page.goto("/reports");
  await expect(page).toHaveURL("/login");

  await page.getByRole("link", { name: "Sign up" }).click();
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL("/reports");
  await expect(page.getByText("You have no reports yet.")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // The account pages are only for visitors.
  await page.goto("/login");
  await expect(page).toHaveURL("/reports");

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/reports");
  await expect(page).toHaveURL("/login");

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("The email or password is wrong.")).toBeVisible();

  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/reports");
});

test("someone who keeps guessing a password has to wait", async ({ page }) => {
  test.skip(!process.env.CI, "The limit is off in development.");
  await page.goto("/login");

  await page.getByLabel("Email").fill(email);
  for (let tries = 1; tries <= 4; tries++) {
    await page.getByLabel("Password").fill(`guess-number-${tries}`);
    const answer = page.waitForResponse("**/api/auth/sign-in/email");
    await page.getByRole("button", { name: "Log in" }).click();
    await answer;
  }
  await expect(page.getByText("Too many tries.")).toBeVisible();
});
