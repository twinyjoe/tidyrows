"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { cleanFile, startDownload } from "@/app/reports/actions";
import { CleanForm } from "@/components/clean/clean-form";
import type { CleanOptions } from "@/lib/cleaning";
import { cleanFileName, downloadFile } from "@/lib/download";
import type { Report } from "@/server/engine/report";

/** Cleans an uploaded file. The page around it shows how that goes. */
export function CleanUpload({
  datasetId,
  fileName,
  report,
  earlierOptions,
  finished,
  status,
  children,
}: {
  datasetId: string;
  /** The name of the original file. */
  fileName: string;
  report: Report;
  earlierOptions?: CleanOptions;
  /** The run whose clean file is there to download. */
  finished?: { id: string; options: CleanOptions };
  status: ReactNode;
  children?: ReactNode;
}) {
  const router = useRouter();
  return (
    <CleanForm
      report={report}
      earlierOptions={earlierOptions}
      finishedOptions={finished?.options}
      onStart={async (options) => {
        await cleanFile(datasetId, options);
        router.refresh();
      }}
      onDownload={async () => {
        if (!finished) return;
        const allowed = await startDownload(datasetId, finished.id);
        await downloadFile(allowed, cleanFileName(fileName));
      }}
      status={status}
    >
      {children}
    </CleanForm>
  );
}
