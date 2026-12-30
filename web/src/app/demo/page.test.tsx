import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

import { cleanSample } from "@/app/demo/actions";
import CleanSamplePage from "@/app/demo/clean/page";
import DemoPage from "@/app/demo/page";

import clean from "../../../../contracts/clean-sample.json";
import contract from "../../../../contracts/report.json";

afterEach(() => {
  vi.restoreAllMocks();
});

test("shows the sample report", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(contract));

  const html = renderToStaticMarkup(await DemoPage());
  expect(html).toContain("orders.csv</h1>");
  expect(html).toContain("Quality score");
  expect(html).toContain('href="/demo/clean"');
});

test("offers the fixes for the sample, and no way to upload a file", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(contract));

  const html = renderToStaticMarkup(await CleanSamplePage());
  expect(html).toContain("Clean orders.csv</h1>");
  expect(html).toContain("Remove extra spaces");
  expect(html).not.toContain('type="file"');
});

test("offers another try when the engine is down", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no answer"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  for (const page of [DemoPage, CleanSamplePage]) {
    const html = renderToStaticMarkup(await page());
    expect(html).toContain("not available</h1>");
    expect(html).toContain("Try again");
    expect(html).not.toContain("no answer");
  }
  expect(log).toHaveBeenCalledTimes(2);
});

const fixes = { spaces: true, duplicates: true, markers: [], columns: {} };

test("a visitor can clean the sample without an account", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(clean));
  expect(await cleanSample(fixes)).toEqual(clean);
});

test("cleaning the sample takes only fixes in the agreed shape", async () => {
  const engine = vi.spyOn(globalThis, "fetch");
  for (const wrong of ["a,b\n1,2", { ...fixes, file: "a,b\n1,2" }, {}]) {
    await expect(cleanSample(wrong as never)).rejects.toThrow();
  }
  expect(engine).not.toHaveBeenCalled();
});

test("says why the sample could not be cleaned", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const engine = vi.spyOn(globalThis, "fetch");
  const error = { code: "INVALID_OPTIONS", message: "" };
  engine.mockResolvedValueOnce(Response.json({ error }, { status: 422 }));
  expect(await cleanSample(fixes)).toEqual({ errorCode: "INVALID_OPTIONS" });
  engine.mockRejectedValueOnce(new Error("no answer"));
  expect(await cleanSample(fixes)).toEqual({ errorCode: "NONE" });
});
