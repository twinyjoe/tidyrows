"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  XAxis,
  YAxis,
} from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { ChartRow } from "@/lib/chart";
import { formatCount } from "@/lib/format";

const config = { count: { label: "Cells", color: "var(--chart)" } };

const tooltip = (
  <ChartTooltip
    isAnimationActive={false}
    cursor={{ fill: "var(--muted)", stroke: "none" }}
    content={
      <ChartTooltipContent
        className="max-w-64 break-words"
        labelFormatter={(_, payload) =>
          (payload[0]?.payload as ChartRow | undefined)?.label
        }
      />
    }
  />
);

/**
 * Draws the bars. Load it through `LazyChart`, because Recharts is large and
 * most columns stay closed.
 */
export function CellBarChart({
  rows,
  horizontal,
}: {
  rows: ChartRow[];
  horizontal: boolean;
}) {
  // Two labels can be equal once they are cut, so the position is the key.
  const axisLabel = (index: number) => rows[index]?.axisLabel ?? "";
  const data = rows.map((row, index) => ({ ...row, index }));
  const bar = {
    dataKey: "count",
    fill: "var(--color-count)",
    isAnimationActive: false,
  };

  if (horizontal) {
    return (
      <ChartContainer config={config} className="aspect-auto size-full">
        <BarChart data={data} layout="vertical" margin={{ right: 48 }}>
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="index"
            tickFormatter={axisLabel}
            interval={0}
            width="auto"
            tickLine={false}
            axisLine={false}
          />
          {tooltip}
          <Bar {...bar} maxBarSize={20} radius={[0, 4, 4, 0]}>
            <LabelList
              dataKey="count"
              position="right"
              className="fill-foreground!"
              formatter={(count) => formatCount(Number(count))}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    );
  }

  return (
    <ChartContainer config={config} className="aspect-auto size-full">
      <BarChart data={data} barCategoryGap={1} margin={{ top: 8, right: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="index"
          tickFormatter={axisLabel}
          interval="preserveStartEnd"
          minTickGap={12}
          tickLine={false}
        />
        <YAxis
          allowDecimals={false}
          niceTicks="snap125"
          tickFormatter={formatCount}
          width="auto"
          tickLine={false}
          axisLine={false}
        />
        {tooltip}
        <Bar {...bar} maxBarSize={40} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
