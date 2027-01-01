import { prisma } from "@/server/data/client";

/**
 * Finds the files of all accounts that have to go, oldest first. Only the daily
 * cleanup may use it: this is the one function that looks at private records
 * without a user's id. It gives each owner's id, so that everything after it goes
 * through the usual functions, and nothing that a person could see.
 */
export function listLeftovers(before: { upload: Date; file: Date }) {
  return prisma.dataset.findMany({
    where: {
      OR: [
        { status: "deleting" },
        { status: "awaiting_upload", createdAt: { lt: before.upload } },
        {
          status: { in: ["uploaded", "analyzing", "ready", "failed"] },
          fileState: { not: "deleted" },
          createdAt: { lt: before.file },
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, status: true },
  });
}
