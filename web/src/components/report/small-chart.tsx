import {
  histogramRows,
  timelineRows,
  topValueRows,
  type ChartRow,
} from "@/lib/chart";
import type { Report } from "@/server/engine/report";

const WIDTH = 96;
const HEIGHT = 24;

/**
 * The shape of a column at a glance. It has no numbers of its own: the column's
 * details have the full chart and a table.
 */
export function SmallChart({ column }: { column: Report["columns"][number] }) {
  const rows = chartRows(column);
  const most = Math.max(...rows.map(({ count }) => count));
  // One bar, or many of the same height, would only look like a full box.
  if (rows.length < 2 || (column.type === "text" && most === 1)) {
    return <span className="text-muted-foreground">No chart</span>;
  }

  const isText = column.type === "text";
  const shown = isText ? rows.slice(0, 3) : rows;
  const slot = (isText ? HEIGHT : WIDTH) / shown.length;
  const thickness = isText ? 6 : slot - 1;
  return (
    <>
      <span className="sr-only">
        Most cells: {rows.find(({ count }) => count === most)?.label}
      </span>
      <svg
        aria-hidden
        width={WIDTH}
        height={HEIGHT}
        className="fill-chart block"
      >
        {shown.map(({ count }, index) => {
          const length =
            count && Math.max(1, (count / most) * (isText ? WIDTH : HEIGHT));
          return isText ? (
            <rect
              key={index}
              y={index * slot + (slot - thickness) / 2}
              width={length}
              height={thickness}
            />
          ) : (
            <rect
              key={index}
              x={index * slot}
              y={HEIGHT - length}
              width={thickness}
              height={length}
            />
          );
        })}
      </svg>
    </>
  );
}

function chartRows(column: Report["columns"][number]): ChartRow[] {
  switch (column.type) {
    case "number": {
      const { histogram, currency } = column.statistics;
      return histogram ? histogramRows(histogram, currency) : [];
    }
    case "date": {
      const { timeline } = column.statistics;
      return timeline ? timelineRows(timeline) : [];
    }
    case "text":
      return topValueRows(column.statistics);
    case "empty":
      return [];
  }
}
