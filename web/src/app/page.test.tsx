import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import HomePage from "@/app/page";

test("home page has one heading and says what the app does", () => {
  const html = renderToStaticMarkup(<HomePage />);

  expect(html.match(/<h1/g)).toHaveLength(1);
  expect(html).toContain("fix it</h1>");
  expect(html).toContain("download a clean copy");
  expect(html).toContain("Your original file stays unchanged.");
});

test("home page leads to the sample and to an account", () => {
  const html = renderToStaticMarkup(<HomePage />);
  for (const path of ["/demo", "/signup", "/login"]) {
    expect(html).toContain(`href="${path}"`);
  }
});
