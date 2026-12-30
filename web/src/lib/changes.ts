import { formatCount, plural } from "@/lib/format";
import type { Changes } from "@/server/engine/cleaning";
import type { Report } from "@/server/engine/report";

/** Puts what a cleaning run did into words, for the whole file. */
export function describeChanges(
  changes: Changes,
  report: Report,
  columnNames: string[],
) {
  const removed = report.rowCount - changes.rowCount;
  const cellFixes: [name: string, count: number][] = [
    ["Extra spaces removed", changes.spaces],
    ["Footnote marks removed", changes.footnotes],
    ["Dates rewritten", changes.dates],
    ["Number words written as digits", changes.numberWords],
    ["Money written as plain numbers", changes.money],
    ["Names fixed", changes.names],
    ["Unusual values changed", changes.outliers],
    ["Missing values filled", changes.missing],
    ["Numbers scaled", changes.scaled],
  ];
  const rowFixes: [name: string, count: number][] = [
    ["Duplicate rows removed", changes.duplicates],
    ["Rows removed for an unusual value", changes.outlierRows],
    ["Rows removed for a missing value", changes.missingRows],
  ];
  const sum = cellFixes.reduce((total, [, count]) => total + count, 0);
  const names = (positions: number[]) =>
    positions
      .map((position) => `"${columnNames[position] ?? position + 1}"`)
      .join(", ");
  const stay = (count: number) =>
    count === 1 ? "stays as it was" : "stay as they were";
  const newDuplicates =
    changes.duplicates - report.problems.duplicates.rowCount;

  return {
    summary:
      changes.changedCells + removed === 0
        ? "Nothing changed, because these fixes found nothing to do."
        : `${plural(changes.changedCells, "cell")} changed and ${plural(removed, "row")} removed. The clean file has ${plural(changes.rowCount, "row")}.`,
    fixes: [...cellFixes, ...rowFixes].filter(([, count]) => count > 0),
    notes: [
      sum !== changes.changedCells &&
        "The fixes can add up to another number than the changed cells. A cell can have several fixes, and some fixed rows were removed.",
      newDuplicates > 0 &&
        `The report counted ${plural(report.problems.duplicates.rowCount, "duplicate row")}. The other fixes made ${formatCount(newDuplicates)} more rows the same.`,
      changes.unclearDatesKept > 0 &&
        `${plural(changes.unclearDatesKept, "date")} with two readings ${stay(changes.unclearDatesKept)}.`,
      changes.notDates > 0 &&
        `${plural(changes.notDates, "value")} in a date column cannot be read as a date and ${stay(changes.notDates)}.`,
      changes.notNumbers > 0 &&
        `${plural(changes.notNumbers, "value")} in a money column cannot be read as a number and ${stay(changes.notNumbers)}.`,
      changes.notScaled > 0 &&
        `${plural(changes.notScaled, "value")} in a scaled column cannot be compared with the other numbers and ${stay(changes.notScaled)}.`,
      changes.missingKept > 0 &&
        `${plural(changes.missingKept, "missing value")} ${stay(changes.missingKept)}, because the column has nothing to fill in.`,
      changes.outliersNotChecked.length > 0 &&
        `Unusual values could not be checked in ${names(changes.outliersNotChecked)}, because at least half of the numbers are the same.`,
      changes.scaledToZero.length > 0 &&
        `All numbers in ${names(changes.scaledToZero)} are the same, so scaling made them 0.`,
    ].filter((note) => note !== false),
  };
}
