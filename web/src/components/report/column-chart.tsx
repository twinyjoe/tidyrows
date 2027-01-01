import type { ReactNode } from "react";

import { CellValue, ExtraSpacesNote } from "@/components/report/cell-value";
import { LazyChart } from "@/components/report/lazy-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  histogramRows,
  timelineRows,
  timelineUnit,
  topValueRows,
} from "@/lib/chart";
import { formatCount, formatNumber, plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

type Column = Report["columns"][number];
type ColumnOf<Type extends Column["type"]> = Extract<Column, { type: Type }>;

const madeBeforeCharts =
  "This report was made before there were charts. Upload the file again to see them.";

/** A chart of one column and a table with the same numbers. */
export function ColumnChart({
  column,
}: {
  column: Exclude<Column, { type: "empty" }>;
}) {
  switch (column.type) {
    case "number":
      return <NumberChart column={column} />;
    case "date":
      return <DateChart column={column} />;
    case "text":
      return <TextChart column={column} />;
  }
}

function NumberChart({
  column: { statistics },
}: {
  column: ColumnOf<"number">;
}) {
  const { histogram, currency, outlierLimits: limits } = statistics;
  const title = "Cells by value";
  if (!histogram) return <Chart title={title} note={madeBeforeCharts} />;
  if (statistics.min === statistics.max) {
    const only = formatNumber(statistics.min, currency);
    return <Chart title={title} note={`Every number here is ${only}.`} />;
  }

  const rows = histogramRows(histogram, currency);
  // Only there if there are limits.
  const below = `below ${formatNumber(limits?.lower ?? null, currency)}`;
  const above = `above ${formatNumber(limits?.upper ?? null, currency)}`;
  const left = [
    histogram.below > 0 && `${formatCount(histogram.below)} ${below}`,
    histogram.above > 0 && `${formatCount(histogram.above)} ${above}`,
  ].filter((part) => part !== false);
  return (
    <Chart
      title={title}
      about="How many cells fall into each range."
      note={
        left.length > 0 &&
        `Unusual values are not in the chart: ${left.join(" and ")}.`
      }
      table={[
        ...(histogram.below > 0
          ? [{ name: `Unusual, ${below}`, count: histogram.below }]
          : []),
        ...rows.map(({ label, count }) => ({ name: label, count })),
        ...(histogram.above > 0
          ? [{ name: `Unusual, ${above}`, count: histogram.above }]
          : []),
      ]}
      tableHead="Value"
    >
      <LazyChart rows={rows} />
    </Chart>
  );
}

function DateChart({ column: { statistics } }: { column: ColumnOf<"date"> }) {
  const { timeline, ambiguousCount, earliest } = statistics;
  if (!timeline) return <Chart title="Cells by date" note={madeBeforeCharts} />;
  if (timeline.bins.length === 0) {
    const note = "Every date here has two readings, so there is no chart.";
    return <Chart title="Cells by date" note={note} />;
  }
  if (timeline.bins.length === 1) {
    const which = ambiguousCount > 0 ? "with one reading" : "here";
    const note = `Every date ${which} is ${earliest}.`;
    return <Chart title="Cells by date" note={note} />;
  }

  const rows = timelineRows(timeline);
  return (
    <Chart
      title={`Cells per ${timelineUnit(timeline)}`}
      about={`How many dates fall into each ${timelineUnit(timeline)}.`}
      note={
        ambiguousCount > 0 &&
        `${plural(ambiguousCount, "date")} with two readings ${ambiguousCount === 1 ? "is" : "are"} not in the chart.`
      }
      table={rows.map(({ label, count }) => ({ name: label, count }))}
      tableHead="Date"
    >
      <LazyChart rows={rows} />
    </Chart>
  );
}

function TextChart({ column }: { column: ColumnOf<"text"> }) {
  const { topValues } = column.statistics;
  const table = topValues.map(({ value, count }) => ({
    name: <CellValue value={value} />,
    count,
  }));
  const chart = (note: ReactNode, children?: ReactNode) => (
    <Chart
      title="Most common values"
      about="How many cells have each value."
      note={note}
      table={table}
      tableHead="Value"
    >
      {children}
    </Chart>
  );
  if (column.distinctCount === 1) {
    return chart("Every filled cell has the same value.");
  }
  if (topValues[0]?.count === 1) {
    return chart("Every value appears only once, so there is no chart.");
  }

  const hasMore = column.distinctCount > topValues.length;
  return chart(
    <>
      {hasMore &&
        `The ${topValues.length} most common of ${formatCount(column.distinctCount)} different values. `}
      <ExtraSpacesNote values={topValues.map(({ value }) => value)} />
    </>,
    <LazyChart rows={topValueRows(column.statistics)} horizontal />,
  );
}

function Chart({
  title,
  about,
  note,
  table,
  tableHead,
  children,
}: {
  title: string;
  /** What the bars mean. Left out when there are none. */
  about?: string;
  note?: ReactNode;
  table?: { name: ReactNode; count: number }[];
  tableHead?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-lg border p-4">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-muted-foreground mt-1 text-sm empty:hidden">
        {children && about} {note}
      </p>
      {children && <div className="mt-4">{children}</div>}
      {table && (
        <details className="mt-3 text-sm">
          <summary className="w-fit cursor-pointer underline underline-offset-4">
            Show as a table
          </summary>
          <Table className="mt-2">
            <TableHeader>
              <TableRow>
                <TableHead>{tableHead}</TableHead>
                <TableHead className="text-right">Cells</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.map(({ name, count }, index) => (
                <TableRow key={index}>
                  <TableCell className="whitespace-normal">{name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCount(count)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      )}
    </div>
  );
}
