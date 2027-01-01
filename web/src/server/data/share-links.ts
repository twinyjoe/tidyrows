import { randomBytes } from "node:crypto";

import { toSharedReport } from "@/lib/shared-report";
import { prisma } from "@/server/data/client";
import { lockDataset } from "@/server/data/datasets";
import { reportSchema } from "@/server/engine/report";

// Every function but the last takes the signed-in user's id first and puts it in
// the query.
// Someone else's record looks exactly like one that does not exist.

/** The link that works now for the report of this file. */
function activeLink(userId: string, datasetId: string) {
  return {
    revokedAt: null,
    report: { datasetId, dataset: { userId, status: "ready" as const } },
  };
}

/** The token of the link that works now, or null if there is none. */
export async function getShareToken(userId: string, datasetId: string) {
  const link = await prisma.shareLink.findFirst({
    where: activeLink(userId, datasetId),
    select: { token: true },
  });
  return link?.token ?? null;
}

/**
 * Adds a link unless one works already. Gives false if the user has no such
 * report.
 */
export function createShareLink(userId: string, datasetId: string) {
  return prisma.$transaction(async (transaction) => {
    // Two open tabs could otherwise add two links at the same time.
    if (!(await lockDataset(transaction, userId, datasetId))) return false;
    const where = activeLink(userId, datasetId);
    if ((await transaction.shareLink.count({ where })) === 0) {
      await transaction.shareLink.create({
        data: {
          // 256 random bits, so nobody can guess a link.
          token: randomBytes(32).toString("base64url"),
          report: { connect: { datasetId } },
        },
      });
    }
    return true;
  });
}

/** Turns the link of this report off for good. A new one gets another token. */
export async function revokeShareLink(userId: string, datasetId: string) {
  await prisma.shareLink.updateMany({
    where: activeLink(userId, datasetId),
    data: { revokedAt: new Date() },
  });
}

/**
 * The shared part of a report, for anyone who has a link that works. This is
 * the only way to a report without its owner's id. Gives null for every other
 * token, whatever the reason.
 */
export async function getSharedReport(token: string) {
  // The shape of a real token. Anything else need not reach the database.
  if (!/^[\w-]{43}$/.test(token)) return null;
  const link = await prisma.shareLink.findFirst({
    where: { token, revokedAt: null, report: { dataset: { status: "ready" } } },
    select: { report: { select: { summary: true } } },
  });
  return link && toSharedReport(reportSchema.parse(link.report.summary));
}
