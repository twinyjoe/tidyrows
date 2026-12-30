import { CellValue, ExtraSpacesNote } from "@/components/report/cell-value";
import { ColumnChart } from "@/components/report/column-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount, formatNumber, plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

type Column = Report["columns"][number];

export const typeNames = {
  number: "Number",
  date: "Date",
  text: "Text",
  empty: "Empty",
} as const;

const problemNames = {
  missing: "Missing",
  outlier: "Unusual value",
  spaces: "Extra spaces",
  wrongType: "Wrong type",
  mixedDates: "Another date format",
  mixedNumbers: "Another number format",
  footnote: "Footnote mark",
} as const;

/** Column names can repeat or hold any character, so links use the position. */
export function columnId(index: number) {
  return `column-${index + 1}`;
}

/** A link without words cannot be seen or read out. */
export function columnName(name: string, index: number) {
  return name.trim() === "" ? `Column ${index + 1} (no name)` : name;
}

export function ColumnDetails({ columns }: { columns: Report["columns"] }) {
  return (
    <section aria-labelledby="column-details">
      <h2 id="column-details" className="mb-4 text-xl font-semibold">
        Column details
      </h2>
      <div className="divide-y rounded-lg border">
        {columns.map((column, index) => (
          <details key={index}>
            <summary className="hover:bg-muted/50 cursor-pointer px-4 py-3 font-medium break-all">
              {columnName(column.name, index)}{" "}
              <span className="text-muted-foreground font-normal">
                {typeNames[column.type]}
              </span>
            </summary>
            {/* The id is inside, so following a link to it opens the details. */}
            <div
              id={columnId(index)}
              className="grid scroll-mt-16 gap-8 px-4 pt-2 pb-6 md:grid-cols-2"
            >
              <div className="flex min-w-0 flex-col gap-6">
                {column.type !== "empty" && <ColumnChart column={column} />}
                {column.type !== "text" && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Statistics</h3>
                    <Statistics column={column} />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <h3 className="mb-2 text-sm font-medium">
                  Examples of problems
                </h3>
                <Examples examples={column.examples} />
              </div>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function Statistics({ column }: { column: Exclude<Column, { type: "text" }> }) {
  switch (column.type) {
    case "number": {
      const { statistics } = column;
      const limits = statistics.outlierLimits;
      const amount = (value: number | null) =>
        formatNumber(value, statistics.currency);
      return (
        <>
          <Facts
            facts={[
              ["Lowest", amount(statistics.min)],
              ["Highest", amount(statistics.max)],
              ["Average", amount(statistics.mean)],
              ["Median", amount(statistics.median)],
              ["Standard deviation", amount(statistics.standardDeviation)],
              [
                "Middle half of values",
                `${amount(statistics.firstQuartile)} to ${amount(statistics.thirdQuartile)}`,
              ],
              [
                "Unusual if outside",
                limits
                  ? `${amount(limits.lower)} to ${amount(limits.upper)}`
                  : "Not checked",
              ],
            ]}
          />
          {limits && (
            <p className="text-muted-foreground mt-2 text-sm">
              A value is unusual when it is further from the middle half than
              1.5 times the width of that half.
            </p>
          )}
        </>
      );
    }
    case "date": {
      const { earliest, latest, ambiguousCount } = column.statistics;
      const dayFirst = column.statistics.dayFirstCount ?? 0;
      const monthFirst = column.statistics.monthFirstCount ?? 0;
      return (
        <>
          <Facts
            facts={[
              ["Earliest", earliest ?? "Not certain"],
              ["Latest", latest ?? "Not certain"],
              ["Dates with two readings", formatCount(ambiguousCount)],
            ]}
          />
          {ambiguousCount > 0 && (
            <p className="text-muted-foreground mt-2 text-sm">
              A date such as 03/04/2026 can mean 3 April or March 4. These are
              left out of the earliest and latest date.
            </p>
          )}
          {dayFirst > 0 && monthFirst > 0 && (
            <p className="text-muted-foreground mt-2 text-sm">
              This column mixes two ways to write a date:{" "}
              {plural(dayFirst, "date")} with the day first, such as 25/09/2026,
              and {formatCount(monthFirst)} with the month first, such as
              09/25/2026.
            </p>
          )}
        </>
      );
    }
    case "empty":
      return (
        <p className="text-muted-foreground text-sm">
          This column has no filled cells.
        </p>
      );
  }
}

function Facts({ facts }: { facts: [name: string, value: string][] }) {
  return (
    <dl className="divide-y text-sm">
      {facts.map(([name, value]) => (
        <div key={name} className="flex justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Examples({ examples }: { examples: Column["examples"] }) {
  if (examples.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No problems found in this column.
      </p>
    );
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">Row</TableHead>
            <TableHead>Problem</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {examples.map(({ problem, row, value }) => (
            <TableRow key={`${problem}-${row}`}>
              <TableCell className="text-right tabular-nums">
                {formatCount(row)}
              </TableCell>
              <TableCell>{problemNames[problem]}</TableCell>
              <TableCell className="whitespace-normal">
                <CellValue value={value} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-muted-foreground mt-2 text-sm empty:hidden">
        <ExtraSpacesNote values={examples.map(({ value }) => value)} />
      </p>
    </>
  );
}
