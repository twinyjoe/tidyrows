import { expect, test } from "vitest";

import { describeChanges } from "@/lib/changes";
import { cleanFileName } from "@/lib/download";
import { changesSchema, type Changes } from "@/server/engine/cleaning";
import { reportSchema } from "@/server/engine/report";

import states from "../../../contracts/clean-run.json";
import contract from "../../../contracts/report.json";

const report = reportSchema.parse(contract);
const names = report.columns.map(({ name }) => name);

const describe = (changes: Changes) => describeChanges(changes, report, names);

const nothing: Changes = {
  ...changesSchema.parse(
    Object.fromEntries(
      Object.entries(states.done.changes).map(([name, value]) => [
        name,
        Array.isArray(value) ? [] : 0,
      ]),
    ),
  ),
  rowCount: report.rowCount,
};

test("gives totals for the whole file and lists only fixes that did something", () => {
  const { summary, fixes, notes } = describe(
    changesSchema.parse(states.done.changes),
  );
  expect(summary).toBe(
    "12 cells changed and 1 row removed. The clean file has 7 rows.",
  );
  expect(fixes).toEqual([
    ["Extra spaces removed", 2],
    ["Dates rewritten", 2],
    ["Money written as plain numbers", 1],
    ["Unusual values changed", 1],
    ["Missing values filled", 1],
    ["Numbers scaled", 7],
    ["Duplicate rows removed", 1],
  ]);
  // 14 fixes in 12 cells.
  expect(notes).toHaveLength(1);
  expect(notes[0]).toContain("A cell can have several fixes");
});

test("says so when nothing changed", () => {
  const { summary, fixes, notes } = describe(nothing);
  expect(summary).toContain("Nothing changed");
  expect([fixes, notes]).toEqual([[], []]);
});

test("explains what stayed, in which columns, and extra duplicates", () => {
  const { notes } = describe({
    ...nothing,
    rowCount: 5,
    duplicates: 3,
    unclearDatesKept: 1,
    notDates: 2,
    notNumbers: 1,
    notScaled: 2,
    missingKept: 1,
    outliersNotChecked: [3],
    scaledToZero: [2, 3],
  });
  expect(notes).toEqual([
    "The report counted 1 duplicate row. The other fixes made 2 more rows the same.",
    "1 date with two readings stays as it was.",
    "2 values in a date column cannot be read as a date and stay as they were.",
    "1 value in a money column cannot be read as a number and stays as it was.",
    "2 values in a scaled column cannot be compared with the other numbers and stay as they were.",
    "1 missing value stays as it was, because the column has nothing to fill in.",
    'Unusual values could not be checked in "tax_rate", because at least half of the numbers are the same.',
    'All numbers in "amount", "tax_rate" are the same, so scaling made them 0.',
  ]);
});

test("names the clean file after the original", () => {
  expect(cleanFileName("orders.csv")).toBe("orders-clean.csv");
  expect(cleanFileName("My.Orders.CSV")).toBe("My.Orders-clean.CSV");
  expect(cleanFileName("data.tsv")).toBe("data-clean.tsv");
});
