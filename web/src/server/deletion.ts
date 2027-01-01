import {
  createDataset,
  listDatasets,
  markDeleting,
  markFileDeleted,
  markFileDeleting,
  markUnfinishedDeleting,
  NoRoomError,
  removeDataset,
} from "@/server/data/datasets";
import { deleteEngineFiles } from "@/server/engine/files";
import { isEngineUp } from "@/server/engine/health";

/**
 * Deletes a file with everything that belongs to it. Changes nothing for a
 * record that is missing or belongs to someone else.
 */
export async function deleteDataset(userId: string, datasetId: string) {
  const exists = await markDeleting(userId, datasetId);
  // Nobody has to wait until a sleeping engine is awake. The list, which opens
  // next, tries again.
  if (exists && (await isEngineUp())) await finishDeletion(userId, datasetId);
}

/**
 * Deletes the stored file but keeps its report. If the engine does not answer,
 * the file stays marked, and the next daily cleanup tries again.
 */
export async function deleteOnlyFile(userId: string, datasetId: string) {
  const exists = await markFileDeleting(userId, datasetId);
  if (!exists) return;
  try {
    await deleteEngineFiles(datasetId);
  } catch (error) {
    console.error("A stored file could not be deleted yet:", error);
    return;
  }
  await markFileDeleted(userId, datasetId);
}

/**
 * Deletes what a cancelled or failed upload left behind. Changes nothing if the
 * file did arrive, so a late call cannot delete a good upload.
 */
export async function discardUpload(userId: string, datasetId: string) {
  const count = await markUnfinishedDeleting(userId, { id: datasetId });
  if (count > 0) await finishDeletion(userId, datasetId);
}

/** Longer than any upload takes, so one that is still running is safe. */
export const UNFINISHED_FOR_MS = 24 * 60 * 60 * 1000;

/**
 * Marks old uploads that never finished, such as after a closed tab or a crash.
 * The list deletes them together with everything else that is marked.
 */
export async function markOldUnfinishedUploads(userId: string) {
  const startedBefore = new Date(Date.now() - UNFINISHED_FOR_MS);
  await markUnfinishedDeleting(userId, { startedBefore });
}

/** Much longer than the 5 minutes in which an upload has to start. */
const STOPPED_FOR_MS = 60 * 60 * 1000;

/**
 * Adds a record for a new upload. If the account is full, it first deletes what
 * takes up room without showing in the list, then tries once more.
 */
export async function createDatasetWithRoom(
  userId: string,
  file: Parameters<typeof createDataset>[1],
) {
  try {
    return await createDataset(userId, file);
  } catch (error) {
    if (!(error instanceof NoRoomError)) throw error;
  }
  const startedBefore = new Date(Date.now() - STOPPED_FOR_MS);
  await markUnfinishedDeleting(userId, { startedBefore });
  const datasets = await listDatasets(userId);
  const deleting = datasets.filter(({ status }) => status === "deleting");
  await Promise.all(deleting.map(({ id }) => finishDeletion(userId, id)));
  return createDataset(userId, file);
}

/**
 * Deletes the stored files, then the record. If the engine does not answer, the
 * record stays marked. The next visit to the list or the next daily cleanup tries
 * again.
 */
export async function finishDeletion(userId: string, datasetId: string) {
  try {
    await deleteEngineFiles(datasetId);
  } catch (error) {
    console.error("Stored files could not be deleted yet:", error);
    return;
  }
  await removeDataset(userId, datasetId);
}
