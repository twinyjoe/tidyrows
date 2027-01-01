"use client";

import { Bar, BarChart, XAxis, YAxis } from "recharts";

import { columnName } from "@/components/report/column-name";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { SharedReport } from "@/lib/shared-report";

/** In the fixed order of the problem colours, which keeps neighbours distinct. */
const kinds = [
  { key: "missingCount", label: "Missing", color: "var(--issue-missing)" },
  { key: "outlierCount", label: "Unusual", color: "var(--issue-outlier)" },
  { key: "formatCount", label: "Format", color: "var(--issue-format)" },
] as const;
const config = Object.fromEntries(
  kinds.map(({ key, label, color }) => [key, { label, color }]),
);

const MOST_COLUMNS = 10;
const LONGEST_NAME = 16;

/** The columns with the most problems. The column table has the same numbers. */
export function ProblemChart({
  columns,
}: {
  columns: SharedReport["columns"];
}) {
  const affected = columns
    .map((column, index) => ({
      ...column,
      index,
      name: columnName(column.name, index),
      total: column.missingCount + column.outlierCount + column.formatCount,
    }))
    .filter(({ total }) => total > 0)
    .sort((a, b) => b.total - a.total);
  // One bar has nothing to compare with, and the list of problems names it.
  if (affected.length < 2) return null;

  const rows = affected.slice(0, MOST_COLUMNS);
  // Two names can be equal, or equal once they are cut, so the position is the key.
  const data = rows.map((row, position) => ({ ...row, position }));
  const shortName = (position: number) => {
    const name = rows[position]?.name ?? "";
    return name.length > LONGEST_NAME
      ? `${name.slice(0, LONGEST_NAME - 1)}…`
      : name;
  };

  return (
    <section
      aria-labelledby="problem-chart"
      className="bg-card rounded-xl border p-5"
    >
      <h2 id="problem-chart" className="text-heading">
        Problems by column
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">
        {affected.length > MOST_COLUMNS &&
          `The ${MOST_COLUMNS} columns with the most problems. `}
        Duplicate rows are not in this chart, and a cell with two kinds of
        problem counts twice.
      </p>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {kinds.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-3 rounded-sm"
              style={{ backgroundColor: color }}
            />
            {label}
          </li>
        ))}
      </ul>
      <ChartContainer
        config={config}
        className="mt-2 aspect-auto w-full"
        style={{ height: rows.length * 32 + 40 }}
      >
        <BarChart data={data} layout="vertical" margin={{ right: 16 }}>
          <XAxis
            type="number"
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="position"
            tickFormatter={shortName}
            interval={0}
            width="auto"
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            isAnimationActive={false}
            cursor={{ fill: "var(--muted)", stroke: "none" }}
            content={
              <ChartTooltipContent
                className="max-w-64 break-words"
                labelFormatter={(_, payload) =>
                  (payload[0]?.payload as { name: string } | undefined)?.name
                }
              />
            }
          />
          {kinds.map(({ key, color }) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="problems"
              fill={color}
              // The gap between two parts of a bar.
              stroke="var(--card)"
              strokeWidth={1}
              maxBarSize={20}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </section>
  );
}
