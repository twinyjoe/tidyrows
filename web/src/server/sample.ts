import { isEngineUp } from "@/server/engine/health";
import { getSampleReport } from "@/server/engine/report";

/** Loads the report of the built-in sample, unless the engine is asleep. */
export async function loadSample() {
  if (!(await isEngineUp())) return { engineAnswers: false, report: null };

  const report = await getSampleReport().catch((error: unknown) => {
    console.error("The sample report failed:", error);
    return null;
  });
  return { engineAnswers: true, report };
}
