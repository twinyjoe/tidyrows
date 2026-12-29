import { expect, test } from "vitest";

import {
  formatBytes,
  formatDateTime,
  formatNumber,
  formatPercent,
  plural,
} from "@/lib/format";

test("keeps small numbers readable", () => {
  expect(formatNumber(1234.567)).toBe("1,234.57");
  expect(formatNumber(0.0012345)).toBe("0.00123");
  expect(formatNumber(0)).toBe("0");
  expect(formatNumber(null)).toBe("Not available");
  expect(formatNumber(780_000_000, "$")).toBe("$780,000,000");
  expect(formatNumber(-1234.5, "€")).toBe("-€1,234.5");
  expect(formatNumber(null, "$")).toBe("Not available");
});

test("shows 100% only when nothing is wrong", () => {
  expect(formatPercent(0.999999)).toBe("99.9%");
  expect(formatPercent(1)).toBe("100%");
});

test("matches the word to the count", () => {
  expect(plural(1, "row")).toBe("1 row");
  expect(plural(1200, "row")).toBe("1,200 rows");
});

test("shows file sizes in the largest unit that fits", () => {
  const mb = 1024 * 1024;
  expect(formatBytes(1)).toBe("1 byte");
  expect(formatBytes(1536)).toBe("1.5 KB");
  expect(formatBytes(100 * mb)).toBe("100 MB");
  expect(formatBytes(100 * mb + 1)).toBe("100.1 MB");
});

test("shows a time in the zone that is asked for", () => {
  const justAfterMidnight = new Date("2026-12-29T00:04:00Z");
  expect(formatDateTime(justAfterMidnight, "UTC")).toBe("Dec 29, 2026, 00:04");
  expect(formatDateTime(justAfterMidnight, "America/New_York")).toBe(
    "Dec 28, 2026, 19:04",
  );
});
