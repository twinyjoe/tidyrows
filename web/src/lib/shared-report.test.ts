import { expect, test } from "vitest";

import { toSharedReport } from "@/lib/shared-report";
import { reportSchema } from "@/server/engine/report";

import contract from "../../../contracts/report.json";

test("a shared report has only counts, column names and types", () => {
  const shared = toSharedReport(reportSchema.parse(contract));

  // Every key at any depth. A new one must be a decision, not an accident.
  const keys = new Set<string>();
  JSON.stringify(shared, (key, value: unknown) => {
    if (key && !/^\d+$/.test(key)) keys.add(key);
    return value;
  });
  expect([...keys].sort()).toEqual(
    [
      ["rowCount", "columnCount", "score", "problems", "columns"],
      ["version", "value", "parts", "name", "weight", "ratio"],
      ["missing", "duplicates", "outliers", "format", "cellCount"],
      ["spaces", "wrongType", "mixedDates", "mixedNumbers", "footnotes"],
      ["type", "missingCount", "outlierCount", "formatCount"],
    ]
      .flat()
      .sort(),
  );
  expect(shared.score.value).toBe(85);
  expect(shared.problems.missing).toEqual({ cellCount: 9 });
  expect(shared.columns[0]).toEqual({
    name: "code",
    type: "text",
    missingCount: 0,
    outlierCount: 0,
    formatCount: 0,
  });
});
