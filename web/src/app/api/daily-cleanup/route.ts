import { createHash, timingSafeEqual } from "node:crypto";

import { cleanUpDaily } from "@/server/daily-cleanup";
import { env } from "@/server/env";

/** In seconds. The longest that Vercel's free plan allows. */
export const maxDuration = 300;

/** Vercel calls this once a day, as vercel.json says, and sends the secret. */
export async function POST(request: Request) {
  if (!hasSecret(request.headers.get("authorization"))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await cleanUpDaily();
  // Only numbers, so the log names no files and no people.
  console.info("Daily cleanup:", result);
  // An error status makes an incomplete run stand out at Vercel.
  return Response.json(result, { status: result.left === 0 ? 200 : 503 });
}

function hasSecret(authorization: string | null) {
  if (!env.CRON_SECRET || !authorization) return false;
  // Comparing hashes takes the same time for every wrong guess.
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(
    hash(authorization),
    hash(`Bearer ${env.CRON_SECRET}`),
  );
}
