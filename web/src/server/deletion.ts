import { markDeleting, removeDataset } from "@/server/data/datasets";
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
