import { z } from "zod";

import { errorDetailsSchema } from "@/lib/analysis";
import { reportSchema } from "@/server/engine/report";
import { askEngine } from "@/server/engine/request";

const analysisSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("running") }),
  z.object({
    status: z.literal("failed"),
    error: z.object({
      code: z.string(),
      details: errorDetailsSchema.optional(),
    }),
  }),
  z.object({ status: z.literal("done"), report: reportSchema }),
]);

export type Analysis = z.infer<typeof analysisSchema>;

/** Starts the analysis. Doing it twice is harmless. */
export async function startEngineAnalysis(datasetId: string) {
  await askEngine("POST", datasetId, "/analysis", "analyze");
}

export async function getEngineAnalysis(datasetId: string): Promise<Analysis> {
  const response = await askEngine("GET", datasetId, "/analysis", "status");
  return analysisSchema.parse(await response.json());
}
