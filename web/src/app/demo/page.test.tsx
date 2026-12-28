import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

import DemoPage from "@/app/demo/page";

import contract from "../../../../contracts/report.json";

afterEach(() => {
  vi.restoreAllMocks();
});

test("shows the sample report", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(contract));

  const html = renderToStaticMarkup(await DemoPage());
  expect(html).toContain("orders.csv</h1>");
  expect(html).toContain("Quality score");
});

test("offers another try when the engine is down", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no answer"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  const html = renderToStaticMarkup(await DemoPage());
  expect(html).toContain("not available</h1>");
  expect(html).toContain("Try again");
  expect(html).not.toContain("no answer");
  expect(log).toHaveBeenCalledOnce();
});
