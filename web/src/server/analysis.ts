import {
  getDataset,
  getReport,
  listDatasets,
  markAnalyzing,
  markFailed,
  saveReport,
} from "@/server/data/datasets";
import { finishDeletion, markOldUnfinishedUploads } from "@/server/deletion";
import {
  getEngineAnalysis,
  startEngineAnalysis,
} from "@/server/engine/analysis";
import { isEngineUp } from "@/server/engine/health";

/** Asks the engine to check a file, for the first time or after a failure. */
export async function startAnalysis(userId: string, datasetId: string) {
  const dataset = await getDataset(userId, datasetId);
  if (dataset?.status !== "uploaded" && dataset?.status !== "failed") return;

  // In this order, "analyzing" always means that the engine knows the job.
  await startEngineAnalysis(datasetId);
  await markAnalyzing(userId, datasetId);
}

/**
 * Loads a file's record and report. If the analysis was still running, it first
 * asks the engine how it went and saves the result. Gives null for a record
 * that is missing or belongs to someone else.
 */
export async function loadReport(userId: string, datasetId: string) {
  let dataset = await getDataset(userId, datasetId);
  if (!dataset) return null;

  let engineAnswers = true;
  if (dataset.status === "analyzing") {
    engineAnswers =
      (await isEngineUp()) && (await saveResult(userId, datasetId));
    dataset = (await getDataset(userId, datasetId)) ?? dataset;
  }
  return {
    dataset,
    engineAnswers,
    report:
      dataset.status === "ready" ? await getReport(userId, datasetId) : null,
  };
}

/**
 * Lists a user's files, newest first. Before that, it asks about analyses that
 * were still running, and deletes what is marked for it or was never finished.
 */
export async function loadReportList(userId: string) {
  await markOldUnfinishedUploads(userId);
  const datasets = await listDatasets(userId);
  const running = datasets.filter(({ status }) => status === "analyzing");
  const deleting = datasets.filter(({ status }) => status === "deleting");
  if (running.length + deleting.length === 0) return datasets;
  // Otherwise the list would open only after every request has given up.
  if (!(await isEngineUp())) return datasets;

  await Promise.all([
    ...running.map(({ id }) => saveResult(userId, id)),
    ...deleting.map(({ id }) => finishDeletion(userId, id)),
  ]);
  return listDatasets(userId);
}

/**
 * Asks the engine how an analysis went and saves the result. Gives false if it
 * did not answer. The job may still be running.
 */
export async function saveResult(userId: string, datasetId: string) {
  const analysis = await getEngineAnalysis(datasetId).catch(
    (error: unknown) => {
      console.error("The engine did not say how an analysis went:", error);
      return null;
    },
  );

  switch (analysis?.status) {
    case "done":
      await saveReport(userId, datasetId, analysis.report);
      break;
    case "failed":
      await markFailed(userId, datasetId, analysis.error);
      break;
    case "none":
      // The engine restarted while it was working on this file.
      await markFailed(userId, datasetId, { code: "INTERRUPTED" });
      break;
  }
  return analysis !== null;
}
