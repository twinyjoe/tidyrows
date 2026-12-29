import { expect, test } from "vitest";

import { accountErrorText, providerErrorText } from "@/lib/account";

test("does not say whether the email or the password is wrong", () => {
  const text = accountErrorText({ code: "INVALID_EMAIL_OR_PASSWORD" });
  expect(text).toBe("The email or password is wrong.");
});

test("asks to wait after too many tries, whatever the code", () => {
  const error = { status: 429, code: "INVALID_EMAIL_OR_PASSWORD" };
  expect(accountErrorText(error)).toContain("Too many tries");
});

test("has an answer for errors it does not know", () => {
  expect(accountErrorText({ code: "SOMETHING_NEW" })).toContain("try again");
  expect(accountErrorText({})).toContain("try again");
});

test("explains a Google or GitHub login that failed", () => {
  expect(providerErrorText("access_denied")).toContain("cancelled");
  expect(providerErrorText("account_not_linked")).toContain("already has");
  // The code comes from the address bar, so it can be anything.
  expect(providerErrorText("<b>new</b>")).toBe(
    "That login did not work. Try again.",
  );
});
