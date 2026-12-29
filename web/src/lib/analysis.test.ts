import { expect, test } from "vitest";

import { analysisProblem } from "@/lib/analysis";

test("offers another try only when it can help", () => {
  expect(analysisProblem("UNREADABLE_CSV").canRetry).toBe(false);
  expect(analysisProblem("INTERRUPTED").canRetry).toBe(true);
  // Not started, or a code this version does not know.
  expect(analysisProblem(null).canRetry).toBe(true);
  expect(analysisProblem("SOMETHING_NEW").canRetry).toBe(true);
});

test("names the row to fix and guesses the cause", () => {
  const text = (code: string, details: object) =>
    analysisProblem(code, details).text;

  const long = text("ROW_LENGTH_MISMATCH", {
    row: 1214,
    found: 9,
    expected: 8,
  });
  expect(long).toContain(
    "Row 1,214 has 9 values, but the first row has 8 column names.",
  );
  expect(long).toContain("needs quotation marks");

  const short = text("ROW_LENGTH_MISMATCH", { row: 3, found: 1, expected: 2 });
  expect(short).toContain("Row 3 has 1 value, but");
  expect(short).toContain("may be missing");

  expect(text("BAD_QUOTES", { row: 12 })).toContain("Row 12 has a quotation");
  expect(text("TOO_MANY_COLUMNS", { found: 1200, limit: 1000 })).toBe(
    "This file has 1,200 columns. The limit is 1,000.",
  );
});

test("a file that has to change is not worth another try", () => {
  for (const code of [
    "EMPTY_FILE",
    "NO_HEADER",
    "ROW_LENGTH_MISMATCH",
    "BAD_QUOTES",
    "TOO_MANY_COLUMNS",
    "UNREADABLE_TEXT",
  ]) {
    expect(analysisProblem(code).canRetry).toBe(false);
  }
});
