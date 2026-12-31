"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";

import { cleanOptionsSchema, type CleanOptions } from "@/lib/cleaning";
import { fileProblem } from "@/lib/upload";
import { startAnalysis } from "@/server/analysis";
import { allowDownload, startCleaning } from "@/server/cleaning";
import {
  createDatasetWithRoom,
  deleteDataset,
  discardUpload,
} from "@/server/deletion";
import { markUploaded, NoRoomError } from "@/server/data/datasets";
import { createShareLink, revokeShareLink } from "@/server/data/share-links";
import { engineUrl } from "@/server/engine/request";
import { createUploadToken } from "@/server/engine/token";
import { requireUser } from "@/server/session";

// Anyone can call these with any input, not only the upload form.

const fileSchema = z
  .object({ name: z.string().min(1), size: z.int() })
  .refine((file) => fileProblem(file) === null);

/**
 * Adds a record for the file and allows the browser to send it. If the account
 * is too full, it gives only the room that is left.
 */
export async function startUpload(input: { name: string; size: number }) {
  const user = await requireUser();
  const file = fileSchema.parse(input);

  const dataset = await createDatasetWithRoom(user.id, {
    originalName: file.name,
    sizeBytes: file.size,
  }).catch((error: unknown) => {
    if (error instanceof NoRoomError) return { freeBytes: error.freeBytes };
    throw error;
  });
  if ("freeBytes" in dataset) return dataset;

  return {
    datasetId: dataset.id,
    url: engineUrl(dataset.id, "/original").href,
    token: await createUploadToken(dataset.id, file.size),
  };
}

/** Notes that the engine has the file, and starts checking it. */
export async function finishUpload(datasetId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(datasetId);
  const isNew = await markUploaded(user.id, id);
  if (!isNew) throw new Error("There is no upload to finish.");
  // If this fails, the file is safe and its page offers another try.
  await tryToStart(user.id, id);
}

/** Cleans up after an upload that was cancelled or failed. */
export async function cancelUpload(datasetId: string) {
  const user = await requireUser();
  await discardUpload(user.id, z.uuid().parse(datasetId));
}

/** Checks a file again after a failure. Gives false if it could not start. */
export async function retryAnalysis(datasetId: string) {
  const user = await requireUser();
  return tryToStart(user.id, z.uuid().parse(datasetId));
}

/** Starts cleaning a file with the chosen fixes, and gives the id of the run. */
export async function cleanFile(datasetId: string, options: CleanOptions) {
  const user = await requireUser();
  const runId = await startCleaning(
    user.id,
    z.uuid().parse(datasetId),
    cleanOptionsSchema.parse(options),
  );
  if (!runId)
    throw new Error("There is no such file, or the fixes do not fit.");
  return runId;
}

/** Allows the browser to download a clean file. */
export async function startDownload(datasetId: string, runId: string) {
  const user = await requireUser();
  const ids = [z.uuid().parse(datasetId), z.uuid().parse(runId)] as const;
  const download = await allowDownload(user.id, ...ids);
  if (!download) throw new Error("There is no such clean file.");
  return download;
}

/** Creates a link that opens this report without an account. */
export async function shareReport(datasetId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(datasetId);
  const exists = await createShareLink(user.id, id);
  if (!exists) throw new Error("There is no such report.");
  revalidatePath(`/reports/${id}`);
}

/** Turns the link to this report off. */
export async function stopSharing(datasetId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(datasetId);
  await revokeShareLink(user.id, id);
  revalidatePath(`/reports/${id}`);
}

/** Deletes a file and its report, then shows the list without it. */
export async function deleteReport(datasetId: string) {
  const user = await requireUser();
  await deleteDataset(user.id, z.uuid().parse(datasetId));
  revalidatePath("/reports");
  // Replaces the page, so the back button does not lead to a missing report.
  redirect("/reports", RedirectType.replace);
}

async function tryToStart(userId: string, datasetId: string) {
  try {
    await startAnalysis(userId, datasetId);
    return true;
  } catch (error) {
    console.error("An analysis could not start:", error);
    return false;
  } finally {
    // Without this, the browser's back button shows the list as it was before.
    revalidatePath("/reports");
  }
}
