import { prisma } from "@/server/data/client";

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
