import { z } from "zod";

import { createEngineToken, type EngineScope } from "@/server/engine/token";
import { env } from "@/server/env";

const errorSchema = z.object({ error: z.object({ code: z.string() }) });

/** The engine did answer, but it refused or failed. */
export class EngineRefusal extends Error {
  constructor(
    status: number,
    readonly code: string,
  ) {
    super(`The engine answered ${status}: ${code}`);
  }
}

/** The address of something about one dataset. Browsers can reach it too. */
export function engineUrl(datasetId: string, path: string) {
  return new URL(`/datasets/${datasetId}${path}`, env.ENGINE_URL);
}

/**
 * Asks the engine for something about one dataset, with a token for only that.
 * It does not check who is asking, so check the owner first.
 */
export async function askEngine(
  method: "GET" | "POST" | "DELETE",
  datasetId: string,
  path: "/report" | "/analysis" | "/clean" | "",
  scope: EngineScope,
  body?: object,
) {
  const token = await createEngineToken(scope, datasetId);
  return sendToEngine(method, engineUrl(datasetId, path), token, body);
}

/** Sends a request with a token that the caller made for it. */
export async function sendToEngine(
  method: "GET" | "POST" | "DELETE",
  url: URL,
  token: string,
  body?: object,
) {
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
  });

  if (!response.ok) {
    const answer = errorSchema.safeParse(
      await response.json().catch(() => null),
    );
    const code = answer.success ? answer.data.error.code : "no error code";
    throw new EngineRefusal(response.status, code);
  }
  return response;
}

/** After this, a request counts as not answered. */
export const ENGINE_TIMEOUT_MS = 10_000;
