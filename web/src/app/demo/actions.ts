"use server";

import { cleanOptionsSchema, type CleanOptions } from "@/lib/cleaning";
import { cleanEngineSample } from "@/server/engine/cleaning";
import { EngineRefusal } from "@/server/engine/request";

/**
 * Cleans the built-in sample with the chosen fixes. Anyone can call this, with
 * any input. It takes only fixes, never a file, and stores nothing.
 */
export async function cleanSample(options: CleanOptions) {
  const fixes = cleanOptionsSchema.parse(options);
  try {
    return await cleanEngineSample(fixes);
  } catch (error) {
    console.error("The sample could not be cleaned:", error);
    return { errorCode: error instanceof EngineRefusal ? error.code : "NONE" };
  }
}
