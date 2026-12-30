import type { Report } from "@/server/engine/report";

/**
 * The part of a report that anyone with a share link may see. Every field is
 * named here, so a field that is added to reports later stays private until
 * someone decides otherwise.
 */
export function toSharedReport(report: Report) {
  const { score, problems } = report;
  const { missing, duplicates, outliers, format } = problems;
  return {
    rowCount: report.rowCount,
    columnCount: report.columnCount,
    score: {
      version: score.version,
      value: score.value,
      parts: score.parts.map(({ name, weight, ratio }) => ({
        name,
        weight,
        ratio,
      })),
    },
    problems: {
      missing: { cellCount: missing.cellCount },
      duplicates: { rowCount: duplicates.rowCount },
      outliers: { cellCount: outliers.cellCount },
      format: {
        cellCount: format.cellCount,
        spaces: format.spaces,
        wrongType: format.wrongType,
        mixedDates: format.mixedDates,
        mixedNumbers: format.mixedNumbers,
        footnotes: format.footnotes,
      },
    },
    columns: report.columns.map((column) => ({
      name: column.name,
      type: column.type,
      missingCount: column.missingCount,
      outlierCount: column.outlierCount,
      formatCount: column.formatCount,
    })),
  };
}

export type SharedReport = ReturnType<typeof toSharedReport>;
