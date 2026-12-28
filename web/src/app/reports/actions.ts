"use server";

import { z } from "zod";

import { fileProblem } from "@/lib/upload";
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

/** Notes that the engine has the file. */
export async function finishUpload(datasetId: string) {
  const user = await requireUser();
  const isNew = await markUploaded(user.id, z.uuid().parse(datasetId));
  if (!isNew) throw new Error("There is no upload to finish.");
}
