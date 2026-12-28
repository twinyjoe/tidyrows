import { z } from "zod";

import { createEngineToken } from "@/server/engine/token";
import { env } from "@/server/env";

const count = z.int().nonnegative();
// The engine sends null when there is nothing to calculate.
const decimal = z.number().nullable();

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
      min: decimal,
      max: decimal,
      mean: decimal,
      standardDeviation: decimal,
      firstQuartile: decimal,
      median: decimal,
      thirdQuartile: decimal,
      outlierLimits: z.object({ lower: decimal, upper: decimal }).nullable(),
    }),
  }),
  z.object({
    ...columnFields,
    type: z.literal("date"),
    statistics: z.object({
      earliest: z.iso.date().nullable(),
      latest: z.iso.date().nullable(),
      ambiguousCount: count,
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
    }),
  }),
  columns: z.array(columnSchema),
});

export type Report = z.infer<typeof reportSchema>;

const errorSchema = z.object({ error: z.object({ code: z.string() }) });

/** Gets the report for the built-in demo file. Everyone may see it. */
export async function getSampleReport(
  engineUrl = env.ENGINE_URL,
): Promise<Report> {
  const token = await createEngineToken("analyze", "sample");
  const response = await fetch(new URL("/datasets/sample/report", engineUrl), {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const code = body.success ? body.data.error.code : "no error code";
    throw new Error(`The engine answered ${response.status}: ${code}`);
  }

  // Zod's own error names fields but not values, so it is safe to log.
  return reportSchema.parse(await response.json());
}
