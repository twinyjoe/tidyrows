import { expect, test } from "vitest";

import { formatNumber, formatPercent, plural } from "@/lib/format";

test("keeps small numbers readable", () => {
  expect(formatNumber(1234.567)).toBe("1,234.57");
  expect(formatNumber(0.0012345)).toBe("0.00123");
  expect(formatNumber(0)).toBe("0");
  expect(formatNumber(null)).toBe("Not available");
});

test("shows 100% only when nothing is wrong", () => {
  expect(formatPercent(0.999999)).toBe("99.9%");
  expect(formatPercent(1)).toBe("100%");
});

test("matches the word to the count", () => {
  expect(plural(1, "row")).toBe("1 row");
  expect(plural(1200, "row")).toBe("1,200 rows");
});
