import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";

const providers = [
  { name: "Google", id: "google", host: "accounts.google.com" },
  { name: "GitHub", id: "github", host: "github.com" },
];

test.beforeEach(({ context }) => {
  // Login tries are limited per address, and all tests come from this computer.
  const visitor = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
  return context.setExtraHTTPHeaders({ "x-forwarded-for": visitor });
});

for (const { name, id, host } of providers) {
  // The unit tests cover a login that succeeds, because the web server then
  // talks to the provider itself.
  test(`a visitor can go to ${name}, cancel there and try again`, async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !process.env.CI && !process.env[`${name.toUpperCase()}_CLIENT_ID`],
      `${name} is not set up in web/.env.`,
    );
    let asked = new URL("about:blank");
    // Answers in place of the provider, so nothing is sent there.
    await page.route(`https://${host}/**`, (route, request) => {
      asked = new URL(request.url());
      const back = new URL(asked.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("error", "access_denied");
      back.searchParams.set("state", asked.searchParams.get("state") ?? "");
      return route.fulfill({
        status: 302,
        headers: { location: back.toString() },
      });
    });

    await page.goto("/signup");
    const button = page.getByRole("button", { name: `Continue with ${name}` });
    await button.click();

    await expect(page).toHaveURL("/login?error=access_denied");
    await expect(page.getByText("The login was cancelled.")).toBeVisible();
    await expect(button).toBeEnabled();
    // This address must match the one saved at the provider exactly.
    expect(asked.searchParams.get("redirect_uri")).toBe(
      `${baseURL}/api/auth/callback/${id}`,
    );
  });
}
