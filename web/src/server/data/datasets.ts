import { Prisma } from "@/generated/prisma/client";
import type { ErrorDetails } from "@/lib/analysis";
import { prisma } from "@/server/data/client";
import { reportSchema, type Report } from "@/server/engine/report";

// Every function takes the signed-in user's id first and puts it in the query.
// Someone else's record looks exactly like one that does not exist.

/** Adds a record for a file that the browser is about to upload. */
export function createDataset(
  userId: string,
  file: { originalName: string; sizeBytes: number },
) {
  return prisma.dataset.create({
    data: {
      userId,
      originalName: file.originalName,
      sizeBytes: file.sizeBytes,
    },
  });
}

export function getDataset(userId: string, datasetId: string) {
  return prisma.dataset.findFirst({ where: { id: datasetId, userId } });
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

export async function getReport(userId: string, datasetId: string) {
  const report = await prisma.report.findFirst({
    where: { datasetId, dataset: { userId } },
  });
  return report && reportSchema.parse(report.summary);
}
