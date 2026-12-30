import { Prisma } from "@/generated/prisma/client";
import type { ErrorDetails } from "@/lib/analysis";
import { cleanOptionsSchema, type CleanOptions } from "@/lib/cleaning";
import { prisma } from "@/server/data/client";
import { changesSchema, type Changes } from "@/server/engine/cleaning";

// Every function takes the signed-in user's id first and puts it in the query.
// Someone else's record looks exactly like one that does not exist.

/**
 * Makes other changes to the runs of this file wait until the transaction ends.
 * Gives false if the user has no such file, or it has no report.
 */
async function lockDataset(
  transaction: Prisma.TransactionClient,
  userId: string,
  datasetId: string,
) {
  const { count } = await transaction.dataset.updateMany({
    where: { id: datasetId, userId, status: "ready" },
    data: { status: "ready" },
  });
  return count === 1;
}

/**
 * Adds a run and gives its id, or null if the user has no such file. It takes
 * the place of a run that is still going or failed. The last finished one stays,
 * because its clean file stays until the new one is finished.
 */
export function createCleanRun(
  userId: string,
  datasetId: string,
  options: CleanOptions,
) {
  return prisma.$transaction(async (transaction) => {
    if (!(await lockDataset(transaction, userId, datasetId))) return null;
    await transaction.cleanRun.deleteMany({
      where: { datasetId, status: { not: "done" } },
    });
    const { id } = await transaction.cleanRun.create({
      data: { datasetId, options },
    });
    return id;
  });
}

/** The newest run, and the last finished one if that is another. */
export async function listCleanRuns(userId: string, datasetId: string) {
  const runs = await prisma.cleanRun.findMany({
    where: { datasetId, dataset: { userId, status: "ready" } },
    orderBy: { createdAt: "desc" },
  });
  return runs.map((run) => ({
    ...run,
    options: cleanOptionsSchema.parse(run.options),
    changes: run.changes === null ? null : changesSchema.parse(run.changes),
  }));
}

/** Says whether this user has this run, with a clean file to show. */
export async function hasCleanFile(
  userId: string,
  datasetId: string,
  runId: string,
) {
  const count = await prisma.cleanRun.count({
    where: {
      id: runId,
      datasetId,
      status: "done",
      dataset: { userId, status: "ready" },
    },
  });
  return count === 1;
}

export async function markCleanRunFailed(
  userId: string,
  datasetId: string,
  runId: string,
  error: { code: string; details?: ErrorDetails },
) {
  await prisma.cleanRun.updateMany({
    where: { id: runId, datasetId, status: "running", dataset: { userId } },
    data: {
      status: "failed",
      errorCode: error.code,
      errorDetails: error.details ?? Prisma.DbNull,
    },
  });
}

/**
 * Saves what a run changed and removes the earlier runs, whose files the engine
 * has deleted. Saving twice, or after a newer run has started, changes nothing.
 */
export async function saveCleanRun(
  userId: string,
  datasetId: string,
  runId: string,
  changes: Changes,
) {
  await prisma.$transaction(async (transaction) => {
    if (!(await lockDataset(transaction, userId, datasetId))) return;
    const { count } = await transaction.cleanRun.updateMany({
      where: { id: runId, datasetId, status: "running" },
      data: { status: "done", changes },
    });
    if (count === 0) return;
    await transaction.cleanRun.deleteMany({
      where: { datasetId, id: { not: runId } },
    });
  });
}
