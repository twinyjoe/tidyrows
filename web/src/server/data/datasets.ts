import { Prisma } from "@/generated/prisma/client";
import type { ErrorDetails } from "@/lib/analysis";
import { MAX_STORED_BYTES } from "@/lib/upload";
import { prisma } from "@/server/data/client";
import { reportSchema, type Report } from "@/server/engine/report";

// Every function takes the signed-in user's id first and puts it in the query.
// Someone else's record looks exactly like one that does not exist.

/** The files of this user leave too little room for another one. */
export class NoRoomError extends Error {
  constructor(readonly freeBytes: number) {
    super("The account has no room for this file.");
  }
}

/**
 * Adds a record for a file that the browser is about to upload. Every record
 * takes room until its file is surely gone, because it may already be stored.
 */
export function createDataset(
  userId: string,
  file: { originalName: string; sizeBytes: number },
) {
  return prisma.$transaction(async (transaction) => {
    // Uploads that start at the same moment wait here for each other. Without
    // this, each of them would see the same free room.
    await transaction.$queryRaw`SELECT id FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const { _sum } = await transaction.dataset.aggregate({
      where: { userId, fileState: { not: "deleted" } },
      _sum: { sizeBytes: true },
    });
    const freeBytes = Math.max(0, MAX_STORED_BYTES - (_sum.sizeBytes ?? 0));
    if (file.sizeBytes > freeBytes) throw new NoRoomError(freeBytes);

    return transaction.dataset.create({
      data: {
        userId,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
      },
    });
  });
}

/** A deleted file counts as missing, even while its stored files still exist. */
export function getDataset(userId: string, datasetId: string) {
  return prisma.dataset.findFirst({
    where: { id: datasetId, userId, status: { not: "deleting" } },
  });
}

/**
 * The user's files with the main result of each, newest first. An upload that
 * never finished has nothing to open, so it is left out.
 */
export function listDatasets(userId: string) {
  return prisma.dataset.findMany({
    where: { userId, status: { not: "awaiting_upload" } },
    orderBy: { createdAt: "desc" },
    // The whole report can be large, and a list does not need it.
    select: {
      id: true,
      originalName: true,
      sizeBytes: true,
      status: true,
      fileState: true,
      createdAt: true,
      report: { select: { score: true, rowCount: true } },
    },
  });
}

/**
 * Notes that the file has arrived. Gives false if there is no such record or it
 * is already past this point, so repeating the call changes nothing.
 */
export async function markUploaded(userId: string, datasetId: string) {
  const { count } = await prisma.dataset.updateMany({
    where: { id: datasetId, userId, status: "awaiting_upload" },
    data: { status: "uploaded" },
  });
  return count === 1;
}

/** Notes that the engine is checking the file, for the first time or again. */
export async function markAnalyzing(userId: string, datasetId: string) {
  await prisma.dataset.updateMany({
    where: {
      id: datasetId,
      userId,
      status: { in: ["uploaded", "failed"] },
    },
    data: {
      status: "analyzing",
      errorCode: null,
      errorDetails: Prisma.DbNull,
    },
  });
}

export async function markFailed(
  userId: string,
  datasetId: string,
  error: { code: string; details?: ErrorDetails },
) {
  await prisma.dataset.updateMany({
    where: { id: datasetId, userId, status: "analyzing" },
    data: {
      status: "failed",
      errorCode: error.code,
      errorDetails: error.details ?? Prisma.DbNull,
    },
  });
}

/**
 * Saves the result of an analysis. Two open tabs can do this at the same time,
 * so only the one that ends the "analyzing" status adds the report.
 */
export async function saveReport(
  userId: string,
  datasetId: string,
  report: Report,
) {
  await prisma.$transaction(async (transaction) => {
    const { count } = await transaction.dataset.updateMany({
      where: { id: datasetId, userId, status: "analyzing" },
      data: { status: "ready" },
    });
    if (count === 0) return;

    await transaction.report.create({
      data: {
        datasetId,
        score: report.score.value,
        scoreVersion: report.score.version,
        rowCount: report.rowCount,
        columnCount: report.columnCount,
        summary: report,
      },
    });
  });
}

/**
 * Makes other changes to the runs and links of this file wait until the
 * transaction ends. Gives false if the user has no such file, or it has no
 * report.
 */
export async function lockDataset(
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

export async function getReport(userId: string, datasetId: string) {
  const report = await prisma.report.findFirst({
    where: { datasetId, dataset: { userId, status: "ready" } },
  });
  return report && reportSchema.parse(report.summary);
}

/**
 * Notes that a file has to go, whatever happens to it now. No other status can
 * follow. Gives false if there is no such record.
 */
export async function markDeleting(userId: string, datasetId: string) {
  const { count } = await prisma.dataset.updateMany({
    where: { id: datasetId, userId },
    data: { status: "deleting" },
  });
  return count === 1;
}

/**
 * Marks uploads that never finished for deletion: one of them, or all that
 * started before a moment. A file that did arrive is never touched. Gives the
 * number of marked records.
 */
export async function markUnfinishedDeleting(
  userId: string,
  which: { id: string } | { startedBefore: Date },
) {
  const { count } = await prisma.dataset.updateMany({
    where: {
      userId,
      status: "awaiting_upload",
      ...("id" in which
        ? { id: which.id }
        : { createdAt: { lt: which.startedBefore } }),
    },
    data: { status: "deleting" },
  });
  return count;
}

/**
 * Notes that the file of a report has to go, while the report stays. From here
 * on nobody can clean it, and its cleaning runs are gone. Gives false if the user
 * has no such report, or its file is already gone.
 */
export function markFileDeleting(userId: string, datasetId: string) {
  return prisma.$transaction(async (transaction) => {
    const { count } = await transaction.dataset.updateMany({
      where: {
        id: datasetId,
        userId,
        status: "ready",
        fileState: { not: "deleted" },
      },
      data: { fileState: "deleting" },
    });
    if (count === 0) return false;
    await transaction.cleanRun.deleteMany({ where: { datasetId } });
    return true;
  });
}

/** Notes that the file is gone, so it takes no more room in the account. */
export async function markFileDeleted(userId: string, datasetId: string) {
  await prisma.dataset.updateMany({
    where: { id: datasetId, userId, fileState: "deleting" },
    data: { fileState: "deleted" },
  });
}

/**
 * Removes a record and its report. Call it only when the stored files are gone,
 * because nothing else knows about them.
 */
export async function removeDataset(userId: string, datasetId: string) {
  await prisma.dataset.deleteMany({
    where: { id: datasetId, userId, status: "deleting" },
  });
}
