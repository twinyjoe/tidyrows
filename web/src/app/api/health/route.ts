import { isDatabaseUp } from "@/server/data/health";
import { isEngineUp } from "@/server/engine/health";

// Without this, a build could save one answer and repeat it forever.
export const dynamic = "force-dynamic";

/** Public, so it says only what is up or down and never why. */
export async function GET() {
  const [database, engine] = await Promise.all([isDatabaseUp(), isEngineUp()]);
  const healthy = database && engine;

  return Response.json(
    {
      status: healthy ? "ok" : "unavailable",
      database: database ? "up" : "down",
      engine: engine ? "up" : "down",
    },
    { status: healthy ? 200 : 503 },
  );
}
