import { SignJWT } from "jose";

import { env } from "@/server/env";

/** What a token between the two servers can allow. The engine checks it. */
export type EngineScope = "analyze" | "clean" | "status" | "delete";

// None of these functions checks who is asking. Check that the user owns the
// dataset first.

/** Creates a token for one action on one dataset. It lasts 1 minute. */
export function createEngineToken(
  scope: EngineScope,
  datasetId: string,
  privateKey = env.ENGINE_TOKEN_PRIVATE_KEY,
) {
  return sign({ scope, dataset_id: datasetId }, "1 minute", privateKey);
}

/** Creates a token for one action on one cleaning run. It lasts 1 minute. */
export function createRunToken(
  scope: "clean" | "status" | "preview" | "download",
  datasetId: string,
  runId: string,
  privateKey = env.ENGINE_TOKEN_PRIVATE_KEY,
) {
  const claims = { scope, dataset_id: datasetId, run_id: runId };
  return sign(claims, "1 minute", privateKey);
}

/**
 * Creates a token that lets a browser send one file of at most `maxBytes`. It
 * must start within 5 minutes, and may take longer to finish.
 */
export function createUploadToken(
  datasetId: string,
  maxBytes: number,
  privateKey = env.ENGINE_TOKEN_PRIVATE_KEY,
) {
  const claims = {
    scope: "upload",
    dataset_id: datasetId,
    max_bytes: maxBytes,
  };
  return sign(claims, "5 minutes", privateKey);
}

function sign(
  claims: Record<string, string | number>,
  lifetime: string,
  privateKey: typeof env.ENGINE_TOKEN_PRIVATE_KEY,
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "EdDSA" })
    .setIssuer("tidyrows-web")
    .setAudience("tidyrows-engine")
    .setExpirationTime(lifetime)
    .sign(privateKey);
}
