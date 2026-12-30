import { z } from "zod";

import { errorDetailsSchema } from "@/lib/analysis";
import type { CleanOptions } from "@/lib/cleaning";
import { askEngine, engineUrl, sendToEngine } from "@/server/engine/request";
import { createRunToken } from "@/server/engine/token";

// None of these functions checks who is asking, so check the owner first.

const count = z.int().nonnegative();

/** What a cleaning run changed: only counts and positions of columns. */
export const changesSchema = z.object({
  rowCount: count,
  changedCells: count,
  spaces: count,
  footnotes: count,
  dates: count,
  unclearDatesKept: count,
  notDates: count,
  // Clean files made before this fix existed do not have it.
  numberWords: count.default(0),
  money: count,
  notNumbers: count,
  names: count,
  duplicates: count,
  outliers: count,
  outlierRows: count,
  outliersNotChecked: z.array(count),
  missing: count,
  missingRows: count,
  missingKept: count,
  scaled: count,
  notScaled: count,
  scaledToZero: z.array(count),
});

export type Changes = z.infer<typeof changesSchema>;

const cleanRunSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("running") }),
  z.object({
    status: z.literal("failed"),
    error: z.object({
      code: z.string(),
      details: errorDetailsSchema.optional(),
    }),
  }),
  z.object({ status: z.literal("done"), changes: changesSchema }),
]);

const previewSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(
    z.object({
      /** The row number in the original, as a spreadsheet shows it. */
      row: count,
      cells: z.array(z.string()),
      /** Old values of the changed cells, by the position of the column. */
      before: z.record(z.string(), z.string()),
    }),
  ),
});

export type Preview = z.infer<typeof previewSchema>;

/** Starts cleaning. Doing it twice for the same run is harmless. */
export async function startEngineCleaning(
  datasetId: string,
  runId: string,
  options: CleanOptions,
) {
  const token = await createRunToken("clean", datasetId, runId);
  const url = engineUrl(datasetId, `/runs/${runId}`);
  await sendToEngine("POST", url, token, options);
}

export async function getEngineCleanRun(datasetId: string, runId: string) {
  const token = await createRunToken("status", datasetId, runId);
  const url = engineUrl(datasetId, `/runs/${runId}`);
  const response = await sendToEngine("GET", url, token);
  return cleanRunSchema.parse(await response.json());
}

/** Gets the first rows of a clean file. They hold cell values: never log them. */
export async function getEnginePreview(
  datasetId: string,
  runId: string,
): Promise<Preview> {
  const token = await createRunToken("preview", datasetId, runId);
  const url = engineUrl(datasetId, `/runs/${runId}/preview`);
  const response = await sendToEngine("GET", url, token);
  return previewSchema.parse(await response.json());
}

/** Lets a browser get a clean file straight from the engine, for 1 minute. */
export async function createDownload(datasetId: string, runId: string) {
  return {
    url: engineUrl(datasetId, `/runs/${runId}/file`).href,
    token: await createRunToken("download", datasetId, runId),
  };
}

const cleanSampleSchema = z.object({
  changes: changesSchema,
  preview: previewSchema,
  file: z.string(),
});

export type CleanSample = z.infer<typeof cleanSampleSchema>;

/** Cleans the built-in demo file. Everyone may do it, and nothing is stored. */
export async function cleanEngineSample(
  options: CleanOptions,
): Promise<CleanSample> {
  const response = await askEngine(
    "POST",
    "sample",
    "/clean",
    "clean",
    options,
  );
  return cleanSampleSchema.parse(await response.json());
}
