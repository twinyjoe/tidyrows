import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, expect, test, vi } from "vitest";

import { cleanSample } from "@/app/demo/actions";
import CleanSamplePage from "@/app/demo/clean/page";
import DemoPage from "@/app/demo/page";
import { visitorAddress } from "@/server/auth";
import { prisma } from "@/server/data/client";
import { isEngineUp } from "@/server/engine/health";

import clean from "../../../../contracts/clean-sample.json";
import contract from "../../../../contracts/report.json";

// Addresses for examples, which nobody has.
const network = `2001:db8:${randomUUID().slice(0, 4)}`;
const visitor = vi.hoisted(() => ({ address: "" }));
visitor.address = `${network}:1::1`;

/** The rows that count the tries of the visitors in this file. */
const ownTries = (...numbers: number[]) => ({
  key: {
    in: numbers.map((number) => {
      const address = `${network}:${number}::1`;
      const headers = new Headers({ "x-forwarded-for": address });
      return `${visitorAddress(headers)}|clean-sample`;
    }),
  },
});

// The engine is awake, except where a test says otherwise.
vi.mock("@/server/engine/health", () => ({
  isEngineUp: vi.fn(async () => true),
}));
// The pages ask for news with the router, which only runs in a browser.
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
// It works only inside a running Next.js server.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": visitor.address }),
}));

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await prisma.rateLimit.deleteMany({ where: ownTries(1, 2, 3) });
  await prisma.$disconnect();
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

test("offers another try when the engine has a problem", async () => {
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

test("says that a sleeping engine is waking up, and asks it nothing", async () => {
  const engine = vi.spyOn(globalThis, "fetch");
  for (const page of [DemoPage, CleanSamplePage]) {
    vi.mocked(isEngineUp).mockResolvedValueOnce(false);
    const html = renderToStaticMarkup(await page());
    expect(html).toContain("Waking up the checker. This can take a minute.");
    expect(html).not.toContain("Try again");
  }
  expect(engine).not.toHaveBeenCalled();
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

test("one visitor cannot clean the sample again and again", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json(clean),
  );
  visitor.address = `${network}:2::1`;
  const answers = await Promise.all(
    Array.from({ length: 12 }, () => cleanSample(fixes)),
  );
  const refused = answers.filter((answer) => "errorCode" in answer);
  expect(refused).toEqual(Array(2).fill({ errorCode: "TOO_MANY_TRIES" }));
  expect(globalThis.fetch).toHaveBeenCalledTimes(10);

  // Another visitor does not have to wait, and this one only for a minute.
  visitor.address = `${network}:3::1`;
  expect(await cleanSample(fixes)).toEqual(clean);
  visitor.address = `${network}:2::1`;
  const { count } = await prisma.rateLimit.updateMany({
    where: ownTries(2),
    data: { lastRequest: Date.now() - 60_000 },
  });
  expect(count).toBe(1);
  expect(await cleanSample(fixes)).toEqual(clean);
});
