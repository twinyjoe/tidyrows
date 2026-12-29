"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";

import { fileProblem } from "@/lib/upload";
import { startAnalysis } from "@/server/analysis";
import { deleteDataset, discardUpload } from "@/server/deletion";
import { createDataset, markUploaded } from "@/server/data/datasets";
import { createUploadToken } from "@/server/engine/token";
import { env } from "@/server/env";
import { requireUser } from "@/server/session";

// Anyone can call these with any input, not only the upload form.

const fileSchema = z
  .object({ name: z.string().min(1), size: z.int() })
  .refine((file) => fileProblem(file) === null);

/** Adds a record for the file and allows the browser to send it. */
export async function startUpload(input: { name: string; size: number }) {
  const user = await requireUser();
  const file = fileSchema.parse(input);

  const dataset = await createDataset(user.id, {
    originalName: file.name,
    sizeBytes: file.size,
  });
  return {
    datasetId: dataset.id,
    url: new URL(`/datasets/${dataset.id}/original`, env.ENGINE_URL).href,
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
