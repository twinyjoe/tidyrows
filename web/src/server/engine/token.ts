import { SignJWT } from "jose";

import { env } from "@/server/env";

/** The one thing a token allows. The engine checks it on every request. */
export type EngineScope =
  "upload" | "analyze" | "clean" | "status" | "preview" | "download" | "delete";

/**
 * Creates a short-lived token for one action on one dataset.
 *
 * It does not check who is asking. Check that the user owns the dataset first.
 */
export function createEngineToken(
  scope: EngineScope,
  datasetId: string,
  privateKey = env.ENGINE_TOKEN_PRIVATE_KEY,
) {
  return new SignJWT({ scope, dataset_id: datasetId })
    .setProtectedHeader({ alg: "EdDSA" })
    .setIssuer("tidyrows-web")
    .setAudience("tidyrows-engine")
    .setExpirationTime(scope === "upload" ? "5 minutes" : "1 minute")
    .sign(privateKey);
}
