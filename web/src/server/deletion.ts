import {
  markDeleting,
  markUnfinishedDeleting,
  removeDataset,
} from "@/server/data/datasets";
import { deleteEngineFiles } from "@/server/engine/files";

/**
 * Deletes a file with everything that belongs to it. Changes nothing for a
 * record that is missing or belongs to someone else.
 */
export async function deleteDataset(userId: string, datasetId: string) {
  const exists = await markDeleting(userId, datasetId);
  if (exists) await finishDeletion(userId, datasetId);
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
const UNFINISHED_FOR_MS = 24 * 60 * 60 * 1000;

/**
 * Marks old uploads that never finished, such as after a closed tab or a crash.
 * The list deletes them together with everything else that is marked.
 */
export async function markOldUnfinishedUploads(userId: string) {
  const startedBefore = new Date(Date.now() - UNFINISHED_FOR_MS);
  await markUnfinishedDeleting(userId, { startedBefore });
}

/**
 * Deletes the stored files, then the record. If the engine does not answer, the
 * record stays marked, and the next visit to the list tries again.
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
