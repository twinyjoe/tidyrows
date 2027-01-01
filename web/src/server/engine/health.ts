import { setTimeout } from "node:timers/promises";
import { z } from "zod";

import { env } from "@/server/env";

const healthSchema = z.object({ status: z.literal("ok") });

/**
 * Asks until the engine answers, which also wakes it up. On a free host it sleeps
 * when nobody uses it. Gives false if it does not answer in time.
 */
export async function wakeEngine(forMs: number, engineUrl = env.ENGINE_URL) {
  const endsAt = Date.now() + forMs;
  while (!(await isEngineUp(engineUrl))) {
    if (Date.now() + PAUSE_MS >= endsAt) return false;
    await setTimeout(PAUSE_MS);
  }
  return true;
}

const PAUSE_MS = 2000;

/** True only if the engine answers in time with the agreed message. */
export async function isEngineUp(engineUrl = env.ENGINE_URL) {
  try {
    const response = await fetch(new URL("/health", engineUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok && healthSchema.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}
