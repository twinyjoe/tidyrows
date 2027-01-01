"use server";

import { headers } from "next/headers";

import { cleanOptionsSchema, type CleanOptions } from "@/lib/cleaning";
import { visitorAddress } from "@/server/auth";
import { countTry } from "@/server/data/tries";
import { cleanEngineSample } from "@/server/engine/cleaning";
import { EngineRefusal } from "@/server/engine/request";

/** For one visitor in a minute. It keeps the small engine free for others. */
const MAX_TRIES = 10;

/**
 * Cleans the built-in sample with the chosen fixes. Anyone can call this, with
 * any input. It takes only fixes, never a file, and stores nothing but the
 * number of tries.
 */
export async function cleanSample(options: CleanOptions) {
  const fixes = cleanOptionsSchema.parse(options);
  try {
    const visitor = visitorAddress(await headers());
    const tries = await countTry(`${visitor}|clean-sample`);
    if (tries > MAX_TRIES) return { errorCode: "TOO_MANY_TRIES" };
    return await cleanEngineSample(fixes);
  } catch (error) {
    console.error("The sample could not be cleaned:", error);
    return { errorCode: error instanceof EngineRefusal ? error.code : "NONE" };
  }
}
