import { z } from "zod";

import { askEngine } from "@/server/engine/request";

const count = z.int().nonnegative();
// The engine sends null when there is nothing to calculate.
const decimal = z.number().nullable();

// Reports saved before there were charts have null in place of these two.
const histogramSchema = z
  .object({
    wholeNumbers: z.boolean(),
    below: count,
    above: count,
    bins: z.array(z.object({ from: z.number(), to: z.number(), count })),
  })
  .nullable()
  .default(null);
const timelineSchema = z
  .object({
    unit: z.enum(["day", "week", "month", "year"]),
    step: z.int().positive(),
    bins: z.array(z.object({ from: z.iso.date(), count })),
  })
  .nullable()
  .default(null);

const columnFields = {
  name: z.string(),
  missingCount: count,
  distinctCount: count,
  outlierCount: count,
  formatCount: count,
  examples: z.array(
    z.object({
      problem: z.enum([
        "missing",
        "outlier",
        "spaces",
        "wrongType",
        "mixedDates",
        "mixedNumbers",
        "footnote",
      ]),
      row: count,
      value: z.string(),
    }),
  ),
};

const columnSchema = z.discriminatedUnion("type", [
  z.object({
    ...columnFields,
    type: z.literal("number"),
    statistics: z.object({
      // Reports with score version 1 read money as text.
      currency: z.string().nullable().default(null),
      // Reports before score version 3 did not list these.
      currencies: z.array(z.string()).nullable().default(null),
      // Reports before score version 4 did not look for numbers in words.
      wordCount: count.default(0),
      min: decimal,
      max: decimal,
      mean: decimal,
      standardDeviation: decimal,
      firstQuartile: decimal,
      median: decimal,
      thirdQuartile: decimal,
      outlierLimits: z.object({ lower: decimal, upper: decimal }).nullable(),
      histogram: histogramSchema,
    }),
  }),
  z.object({
    ...columnFields,
    type: z.literal("date"),
    statistics: z.object({
      earliest: z.iso.date().nullable(),
      latest: z.iso.date().nullable(),
      ambiguousCount: count,
      // Reports before score version 3 did not count these.
      dayFirstCount: count.nullable().default(null),
      monthFirstCount: count.nullable().default(null),
      timeline: timelineSchema,
    }),
  }),
  z.object({
    ...columnFields,
    type: z.literal("text"),
    statistics: z.object({
      topValues: z.array(z.object({ value: z.string(), count })),
    }),
  }),
  z.object({
    ...columnFields,
    type: z.literal("empty"),
    statistics: z.null(),
  }),
]);

export const reportSchema = z.object({
  // Reports saved before other encodings were read do not have this.
  encoding: z.enum(["utf-8", "utf-16", "windows-1252"]).default("utf-8"),
  rowCount: count,
  columnCount: count,
  score: z.object({
    version: count,
    value: z.int().min(0).max(100).nullable(),
    parts: z.array(
      z.object({
        name: z.enum(["completeness", "uniqueness", "consistency", "outliers"]),
        weight: count,
        ratio: z.number().min(0).max(1).nullable(),
      }),
    ),
  }),
  problems: z.object({
    missing: z.object({
      cellCount: count,
      markers: z.array(z.object({ marker: z.string(), count })),
    }),
    duplicates: z.object({ rowCount: count, rows: z.array(count) }),
    outliers: z.object({
      cellCount: count,
      skippedColumns: z.array(z.string()),
    }),
    format: z.object({
      cellCount: count,
      spaces: count,
      wrongType: count,
      mixedDates: count,
      // Reports with score version 1 do not have these.
      mixedNumbers: count.default(0),
      footnotes: count.default(0),
    }),
  }),
  columns: z.array(columnSchema),
});

export type Report = z.infer<typeof reportSchema>;

/** Gets the report for the built-in demo file. Everyone may see it. */
export async function getSampleReport(): Promise<Report> {
  const response = await askEngine("GET", "sample", "/report", "analyze");
  // Zod's own error names fields but not values, so it is safe to log.
  return reportSchema.parse(await response.json());
}
