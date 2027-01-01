import type { CleanOptions } from "@/lib/cleaning";
import {
  createCleanRun,
  hasCleanFile,
  listCleanRuns,
  markCleanRunFailed,
  saveCleanRun,
} from "@/server/data/clean-runs";
import { getDataset, getReport } from "@/server/data/datasets";
import {
  createDownload,
  getEngineCleanRun,
  getEnginePreview,
  startEngineCleaning,
} from "@/server/engine/cleaning";
import { isEngineUp } from "@/server/engine/health";
import { EngineRefusal, ENGINE_TIMEOUT_MS } from "@/server/engine/request";
import type { Report } from "@/server/engine/report";

/**
 * Starts cleaning a file with these fixes. Gives the id of the run, or null if
 * the user has no such file, it has no report, or the fixes do not fit it.
 */
export async function startCleaning(
  userId: string,
  datasetId: string,
  options: CleanOptions,
) {
  const report = await getReport(userId, datasetId);
  if (!report || !fitsReport(options, report)) return null;

  // An earlier run may have finished unseen. Its file replaced the one before
  // it, so note that first.
  await settleRuns(userId, datasetId);
  const runId = await createCleanRun(userId, datasetId, options);
  if (!runId) return null;

  try {
    await startEngineCleaning(datasetId, runId, options);
  } catch (error) {
    console.error("Cleaning could not start:", error);
    // Without an answer it may have started, which its status will tell.
    if (error instanceof EngineRefusal) {
      await markCleanRunFailed(userId, datasetId, runId, error);
    }
  }
  return runId;
}

/**
 * Reports list what they counted as missing, and older ones did not look for all
 * markers. Something that the user never saw as missing must not be changed.
 */
function fitsReport({ markers, columns }: CleanOptions, report: Report) {
  const listed = report.problems.missing.markers
    .map(({ marker }) => marker)
    .filter((marker) => marker !== "empty");
  return (
    markers.every((marker) => listed.includes(marker)) &&
    Object.keys(columns).every((key) => Number(key) < report.columnCount)
  );
}

/**
 * Loads what the page for cleaning a file needs, after asking the engine about a
 * run that was still going. Gives null for a file that is missing, belongs to
 * someone else or has no report.
 */
export async function loadCleaning(userId: string, datasetId: string) {
  const dataset = await getDataset(userId, datasetId);
  const report = await getReport(userId, datasetId);
  if (!dataset || !report) return null;

  const engineAnswers = await settleRuns(userId, datasetId);
  const runs = await listCleanRuns(userId, datasetId);
  return {
    dataset,
    report,
    engineAnswers,
    newestRun: runs[0] ?? null,
    /** The run whose clean file is kept. A newer run may have failed. */
    finishedRun: runs.find(({ status }) => status === "done") ?? null,
  };
}

/**
 * The first rows of a clean file, or "asleep" if the engine has to wake up first.
 * Null if this user has no such file.
 */
export async function loadPreview(
  userId: string,
  datasetId: string,
  runId: string,
) {
  if (!(await hasCleanFile(userId, datasetId, runId))) return null;
  if (!(await isEngineUp())) return "asleep";
  try {
    return await getEnginePreview(datasetId, runId);
  } catch (error) {
    // A newer run has just replaced it.
    if (error instanceof EngineRefusal && error.code === "FILE_NOT_FOUND") {
      return null;
    }
    throw error;
  }
}

/** Lets the browser download a clean file. Null if this user has no such file. */
export async function allowDownload(
  userId: string,
  datasetId: string,
  runId: string,
) {
  if (!(await hasCleanFile(userId, datasetId, runId))) return null;
  return createDownload(datasetId, runId);
}

/**
 * A run is saved just before the engine is asked to start it. Until that request
 * has surely ended, "none" does not mean that the run is lost.
 */
const STARTING_FOR_MS = 2 * ENGINE_TIMEOUT_MS;

/** Gives false if the engine did not answer. The run may still be going. */
async function settleRuns(userId: string, datasetId: string) {
  const runs = await listCleanRuns(userId, datasetId);
  const run = runs.find(({ status }) => status === "running");
  if (!run) return true;
  if (!(await isEngineUp())) return false;

  const state = await getEngineCleanRun(datasetId, run.id).catch(
    (error: unknown) => {
      console.error("The engine did not say how cleaning went:", error);
      return null;
    },
  );
  switch (state?.status) {
    case "done":
      await saveCleanRun(userId, datasetId, run.id, state.changes);
      break;
    case "failed":
      await markCleanRunFailed(userId, datasetId, run.id, state.error);
      break;
    case "none":
      if (Date.now() - run.createdAt.getTime() < STARTING_FOR_MS) break;
      // The engine restarted while it was working on this run.
      await markCleanRunFailed(userId, datasetId, run.id, {
        code: "INTERRUPTED",
      });
      break;
  }
  return state !== null;
}
