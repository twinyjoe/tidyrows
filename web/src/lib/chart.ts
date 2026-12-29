import { withCurrency } from "@/lib/format";
import type { Report } from "@/server/engine/report";

type Column = Report["columns"][number];
type Statistics<Type extends Column["type"]> = Extract<
  Column,
  { type: Type }
>["statistics"];
type Histogram = NonNullable<Statistics<"number">["histogram"]>;
type Timeline = NonNullable<Statistics<"date">["timeline"]>;

/** One bar. The axis has less room than the tooltip and the table. */
export type ChartRow = { label: string; axisLabel: string; count: number };

const LONGEST_AXIS_LABEL = 20;

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

/** Shows as many decimals as the edges of the bins need, so none look equal. */
function edgeFormat(from: number, to: number, currency: string | null) {
  const decimals = Math.min(
    20,
    // The small part covers sums such as 0.1 + 0.2.
    Math.max(0, Math.ceil(-Math.log10(to - from) - 1e-9)),
  );
  const format = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (value: number) => withCurrency(format.format(value), currency);
}

export function histogramRows(
  { bins, wholeNumbers }: Histogram,
  currency: string | null,
): ChartRow[] {
  return bins.map(({ from, to, count }) => {
    const exact = edgeFormat(from, to, currency);
    if (wholeNumbers && to - from === 1) {
      return { label: exact(from), axisLabel: axisNumber(from), count };
    }
    // Without decimals, "10 to 19" is clearer than "10 to under 20".
    const last = wholeNumbers ? to - 1 : to;
    const [start, end] = [axisNumber(from), axisNumber(last)];
    return {
      label: `${exact(from)} to ${wholeNumbers ? "" : "under "}${exact(last)}`,
      axisLabel: start === end ? exact(from) : `${start} to ${end}`,
      count,
    };

    function axisNumber(value: number) {
      return Math.abs(value) < 1_000_000
        ? exact(value)
        : withCurrency(compact.format(value), currency);
    }
  });
}

const dateFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", {
    ...options,
    // The dates have no time, so any other zone could show the day before.
    timeZone: "UTC",
  });
  return (date: string) => format.format(new Date(date));
};
const fullDay = dateFormat({ dateStyle: "medium" });
const shortDay = dateFormat({ month: "short", day: "numeric" });
const month = dateFormat({ month: "short", year: "numeric" });

export function timelineRows({ unit, step, bins }: Timeline): ChartRow[] {
  return bins.map(({ from, count }) => {
    switch (unit) {
      case "day":
        return { label: fullDay(from), axisLabel: shortDay(from), count };
      case "week":
        return {
          label: `Week of ${fullDay(from)}`,
          axisLabel: shortDay(from),
          count,
        };
      case "month":
        return { label: month(from), axisLabel: month(from), count };
      case "year": {
        const year = Number(from.slice(0, 4));
        const label = step === 1 ? `${year}` : `${year} to ${year + step - 1}`;
        return { label, axisLabel: label, count };
      }
    }
  });
}

/** `timelineUnit({ unit: "year", step: 5, bins })` gives "5 years". */
export function timelineUnit({ unit, step }: Timeline) {
  return step === 1 ? unit : `${step} ${unit}s`;
}

export function topValueRows({ topValues }: Statistics<"text">): ChartRow[] {
  return topValues.map(({ value, count }) => {
    const label = showExtraSpaces(value);
    const characters = [...label];
    return {
      label,
      axisLabel:
        characters.length > LONGEST_AXIS_LABEL
          ? `${characters.slice(0, LONGEST_AXIS_LABEL - 1).join("")}…`
          : label,
      count,
    };
  });
}

/** Without the dots, " Rome" and "Rome" would look like the same bar. */
export function showExtraSpaces(value: string) {
  return value.replace(/^\s+|\s+$|\s{2,}/g, (spaces) =>
    "·".repeat(spaces.length),
  );
}
