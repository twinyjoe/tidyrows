import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import HomePage from "@/app/page";

test("home page has one heading and says what the app does", () => {
  const html = renderToStaticMarkup(<HomePage />);

  expect(html.match(/<h1/g)).toHaveLength(1);
  expect(html).toContain("TidyRows</h1>");
  expect(html).toContain("download a clean copy");
});

test("home page leads to the sample", () => {
  expect(renderToStaticMarkup(<HomePage />)).toContain('href="/demo"');
});
