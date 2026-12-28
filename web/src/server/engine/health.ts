import { z } from "zod";

import { env } from "@/server/env";

const healthSchema = z.object({ status: z.literal("ok") });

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
