import { expect, test } from "vitest";

import { analysisProblem } from "@/lib/analysis";

test("offers another try only when it can help", () => {
  expect(analysisProblem("UNREADABLE_CSV").canRetry).toBe(false);
  expect(analysisProblem("INTERRUPTED").canRetry).toBe(true);
  // Not started, or a code this version does not know.
  expect(analysisProblem(null).canRetry).toBe(true);
  expect(analysisProblem("SOMETHING_NEW").canRetry).toBe(true);
});
