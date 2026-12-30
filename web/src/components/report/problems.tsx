import type { ReactNode } from "react";

import { columnId, columnName } from "@/components/report/column-name";
import { formatCount, plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

type Problem = {
  title: string;
  /** Used to put the most affected cells first. */
  cells: number;
  amount: string;
  color: string;
  details: ReactNode;
};

type Column = Report["columns"][number];
type AllProblems = Report["problems"];
type Counts = Pick<
  Column,
  "name" | "missingCount" | "outlierCount" | "formatCount"
>;

/** A shared report leaves out what is optional here. */
type ReportWithProblems = {
  columnCount: number;
  columns: Counts[];
  problems: {
    missing: { cellCount: number; markers?: AllProblems["missing"]["markers"] };
    duplicates: { rowCount: number; rows?: number[] };
    outliers: { cellCount: number; skippedColumns?: string[] };
    format: AllProblems["format"];
  };
};

export function Problems({ report }: { report: ReportWithProblems }) {
  const { missing, duplicates, outliers, format } = report.problems;
  const { columns } = report;
  const skippedColumns = outliers.skippedColumns ?? [];

  const formatKinds = (
    [
      ["extra spaces", format.spaces],
      ["wrong type", format.wrongType],
      ["dates in another format", format.mixedDates],
      ["numbers in another format", format.mixedNumbers],
      ["footnote marks", format.footnotes],
    ] satisfies [name: string, count: number][]
  ).filter(([, count]) => count > 0);

  const problems: Problem[] = [
    {
      title: "Missing values",
      cells: missing.cellCount,
      amount: plural(missing.cellCount, "cell"),
      color: "bg-issue-missing",
      details: (
        <>
          {missing.markers && (
            <p>
              Found as{" "}
              {missing.markers
                .map(({ marker, count }) => {
                  const name = marker === "empty" ? "blank cells" : marker;
                  return `${name} (${formatCount(count)})`;
                })
                .join(", ")}
              .
            </p>
          )}
          <ColumnLinks
            columns={columns}
            count={(column) => column.missingCount}
          />
        </>
      ),
    },
    {
      title: "Duplicate rows",
      cells: duplicates.rowCount * report.columnCount,
      amount: plural(duplicates.rowCount, "row"),
      color: "bg-issue-duplicate",
      details: (
        <p>
          The same as an earlier row in every column
          {duplicates.rows && (
            <>
              : {duplicates.rows.length === 1 ? "row" : "rows"}{" "}
              {duplicates.rows.map(formatCount).join(", ")}
              {duplicates.rowCount > duplicates.rows.length &&
                ` and ${formatCount(duplicates.rowCount - duplicates.rows.length)} more`}
            </>
          )}
          .
        </p>
      ),
    },
    {
      title: "Unusual values worth checking",
      cells: outliers.cellCount,
      amount: plural(outliers.cellCount, "cell"),
      color: "bg-issue-outlier",
      details: (
        <>
          <p>
            Numbers far above or below most of their column. They can still be
            correct.
          </p>
          <ColumnLinks
            columns={columns}
            count={(column) => column.outlierCount}
          />
        </>
      ),
    },
    {
      title: "Format problems",
      cells: format.cellCount,
      amount: plural(format.cellCount, "cell"),
      color: "bg-issue-format",
      details: (
        <>
          <p>
            Found{" "}
            {formatKinds
              .map(([name, count]) => `${name} (${formatCount(count)})`)
              .join(", ")}
            .
            {formatKinds.reduce((sum, [, count]) => sum + count, 0) >
              format.cellCount && " Some cells have more than one of these."}
          </p>
          <ColumnLinks
            columns={columns}
            count={(column) => column.formatCount}
          />
        </>
      ),
    },
  ];
  const found = problems
    .filter((problem) => problem.cells > 0)
    .sort((a, b) => b.cells - a.cells);

  return (
    <section aria-labelledby="problems">
      <h2 id="problems" className="text-xl font-semibold">
        Problems
      </h2>
      {found.length === 0 ? (
        <p className="mt-2">No problems found.</p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {found.map((problem) => (
            <li
              key={problem.title}
              className="bg-card flex flex-col gap-2 rounded-lg border p-4"
            >
              <h3 className="flex items-baseline gap-2 font-medium">
                <span
                  aria-hidden
                  className={`size-3 shrink-0 rounded-sm ${problem.color}`}
                />
                {problem.title}
                <span className="ml-auto shrink-0 tabular-nums">
                  {problem.amount}
                </span>
              </h3>
              <div className="text-muted-foreground flex flex-col gap-2 text-sm">
                {problem.details}
              </div>
            </li>
          ))}
        </ul>
      )}
      {skippedColumns.length > 0 && (
        <p className="text-muted-foreground mt-4 text-sm">
          Not checked for unusual values, because at least half of the numbers
          are the same:{" "}
          {skippedColumns
            .map((name) => name.trim() || "a column without a name")
            .join(", ")}
          .
        </p>
      )}
    </section>
  );
}

function ColumnLinks({
  columns,
  count,
}: {
  columns: Counts[];
  count: (column: Counts) => number;
}) {
  const affected = columns
    .map((column, index) => ({
      name: columnName(column.name, index),
      index,
      count: count(column),
    }))
    .filter((column) => column.count > 0)
    .sort((a, b) => b.count - a.count);

  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {affected.map((column) => (
        <li key={column.index}>
          <a
            href={`#${columnId(column.index)}`}
            className="text-foreground break-all underline underline-offset-4"
          >
            {column.name}
          </a>{" "}
          <span className="tabular-nums">{formatCount(column.count)}</span>
        </li>
      ))}
    </ul>
  );
}
