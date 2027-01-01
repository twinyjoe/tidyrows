"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { cleanFile, startDownload } from "@/app/reports/actions";
import { CleanForm } from "@/components/clean/clean-form";
import { WakingUp } from "@/components/waking-up";
import type { CleanOptions } from "@/lib/cleaning";
import { cleanFileName, downloadFile } from "@/lib/download";
import { useWakeUp } from "@/lib/use-wake-up";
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
  const { isWaking, wakeUp } = useWakeUp();
  return (
    <CleanForm
      report={report}
      earlierOptions={earlierOptions}
      finishedOptions={finished?.options}
      onStart={async (options) => {
        await wakeUp();
        await cleanFile(datasetId, options);
        router.refresh();
      }}
      onDownload={async () => {
        if (!finished) return;
        await wakeUp();
        const allowed = await startDownload(datasetId, finished.id);
        await downloadFile(allowed, cleanFileName(fileName));
      }}
      status={
        isWaking ? (
          <p role="status" className="max-w-prose">
            <WakingUp />
          </p>
        ) : (
          status
        )
      }
    >
      {children}
    </CleanForm>
  );
}
