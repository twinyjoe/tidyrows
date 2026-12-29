import { afterEach, expect, test, vi } from "vitest";

import {
  getEngineAnalysis,
  startEngineAnalysis,
} from "@/server/engine/analysis";

import contract from "../../../../contracts/analysis.json";
import report from "../../../../contracts/report.json";

afterEach(() => {
  vi.restoreAllMocks();
});

test("reads every state agreed in contracts/analysis.json", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  for (const state of [
    contract.none,
    contract.running,
    { status: "done", report },
  ]) {
    fetch.mockResolvedValueOnce(Response.json(state));
    expect(await getEngineAnalysis("a")).toEqual(state);
  }

  fetch.mockResolvedValueOnce(Response.json(contract.failed));
  expect(await getEngineAnalysis("a")).toMatchObject({
    status: "failed",
    error: {
      code: "ROW_LENGTH_MISMATCH",
      details: { row: 3, found: 1, expected: 2 },
    },
  });
});

test("starts with POST and accepts an answer without a body", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 202 }));
  await startEngineAnalysis("a");

  const [url, options] = fetch.mock.calls[0]!;
  expect(String(url)).toMatch(/\/datasets\/a\/analysis$/);
  expect(options?.method).toBe("POST");
});
