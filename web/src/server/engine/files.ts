import { askEngine } from "@/server/engine/request";

/** Deletes everything the engine stores for a dataset. Doing it twice is harmless. */
export async function deleteEngineFiles(datasetId: string) {
  await askEngine("DELETE", datasetId, "", "delete");
}
