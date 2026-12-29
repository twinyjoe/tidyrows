import { expect, test } from "vitest";

import { histogramRows, timelineRows, topValueRows } from "@/lib/chart";

function ranges(
  edges: number[],
  wholeNumbers: boolean,
  currency: string | null = null,
) {
  const bins = edges
    .slice(1)
    .map((to, index) => ({ from: edges[index]!, to, count: 1 }));
  const histogram = { wholeNumbers, below: 0, above: 0, bins };
  return histogramRows(histogram, currency);
}
const labels = (rows: { label: string }[]) => rows.map(({ label }) => label);

test("names ranges of whole numbers by what is inside them", () => {
  expect(labels(ranges([1, 2, 3], true))).toEqual(["1", "2"]);
  expect(labels(ranges([-10, 0, 10], true))).toEqual(["-10 to -1", "0 to 9"]);
});

test("shows enough decimals to tell the edges apart", () => {
  expect(labels(ranges([2.4, 2.6, 2.8], false, "$"))).toEqual([
    "$2.4 to under $2.6",
    "$2.6 to under $2.8",
  ]);
  expect(labels(ranges([1.23, 1.235], false))).toEqual([
    "1.230 to under 1.235",
  ]);
  expect(labels(ranges([0.2, 0.30000000000000004], false))).toEqual([
    "0.2 to under 0.3",
  ]);
});

test("shortens only large numbers on the axis", () => {
  expect(ranges([780_000_000, 800_000_000], false, "$")[0]).toMatchObject({
    label: "$780,000,000 to under $800,000,000",
    axisLabel: "$780M to $800M",
  });
  // Rounded, both ends would read 780M.
  expect(ranges([780_000_000, 780_000_100], false)[0]?.axisLabel).toBe(
    "780,000,000",
  );
});

test("names dates by their unit, in no other time zone", () => {
  const rows = (unit: "day" | "week" | "month" | "year", step = 1) =>
    timelineRows({ unit, step, bins: [{ from: "2020-01-01", count: 1 }] })[0];

  expect(rows("day")).toMatchObject({
    label: "Jan 1, 2020",
    axisLabel: "Jan 1",
  });
  expect(rows("week")?.label).toBe("Week of Jan 1, 2020");
  expect(rows("month")?.label).toBe("Jan 2020");
  expect(rows("year")?.label).toBe("2020");
  expect(rows("year", 5)?.label).toBe("2020 to 2024");
});

test("tells values with extra spaces apart, and cuts long ones on the axis", () => {
  const long = "a very long value that does not fit";
  const topValues = [" Rome", "Rome", "Old  Town", long].map((value) => ({
    value,
    count: 1,
  }));
  const rows = topValueRows({ topValues });
  expect(labels(rows)).toEqual(["·Rome", "Rome", "Old··Town", long]);
  expect(rows[3]?.axisLabel).toBe("a very long value t…");
});
