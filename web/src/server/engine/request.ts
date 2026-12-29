import { z } from "zod";

import { createEngineToken, type EngineScope } from "@/server/engine/token";
import { env } from "@/server/env";

const errorSchema = z.object({ error: z.object({ code: z.string() }) });

/**
 * Asks the engine for something about one dataset, with a token for only that.
 * It does not check who is asking, so check the owner first.
 */
export async function askEngine(
  method: "GET" | "POST" | "DELETE",
  datasetId: string,
  path: "/report" | "/analysis" | "",
  scope: EngineScope,
) {
  const token = await createEngineToken(scope, datasetId);
  const url = new URL(`/datasets/${datasetId}${path}`, env.ENGINE_URL);
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const code = body.success ? body.data.error.code : "no error code";
    throw new Error(`The engine answered ${response.status}: ${code}`);
  }
  return response;
}
