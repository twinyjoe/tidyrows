"use client";

import { useState } from "react";

import { cleanSample } from "@/app/demo/actions";
import { ChangesSummary } from "@/components/clean/changes-summary";
import { CleanForm } from "@/components/clean/clean-form";
import { PreviewTable } from "@/components/clean/preview-table";
import { WakingUp } from "@/components/waking-up";
import { cleaningProblem, type CleanOptions } from "@/lib/cleaning";
import { cleanFileName, saveFile } from "@/lib/download";
import { useWakeUp } from "@/lib/use-wake-up";
import type { CleanSample as Result } from "@/server/engine/cleaning";
import type { Report } from "@/server/engine/report";

/**
 * Cleans the built-in sample. The answer holds the whole clean file, so it stays
 * in this browser tab and the server keeps nothing.
 */
export function CleanSample({
  fileName,
  report,
}: {
  fileName: string;
  report: Report;
}) {
  const [clean, setClean] = useState<Result & { options: CleanOptions }>();
  const [errorCode, setErrorCode] = useState<string>();
  const { isWaking, wakeUp } = useWakeUp();

  return (
    <CleanForm
      report={report}
      earlierOptions={clean?.options}
      finishedOptions={clean?.options}
      onStart={async (options) => {
        await wakeUp();
        const answer = await cleanSample(options);
        if ("errorCode" in answer) {
          setErrorCode(answer.errorCode);
        } else {
          setErrorCode(undefined);
          setClean({ ...answer, options });
        }
      }}
      onDownload={async () => {
        if (!clean) return;
        const content = new Blob([clean.file], { type: "text/csv" });
        saveFile(content, cleanFileName(fileName));
      }}
      status={
        <div role="status" className="max-w-prose">
          {isWaking ? (
            <p>
              <WakingUp />
            </p>
          ) : errorCode ? (
            <p className="text-destructive">{cleaningProblem(errorCode)}</p>
          ) : (
            <p>
              {clean
                ? "The clean file is ready."
                : "Choose the fixes, then look at the result before you download it."}
            </p>
          )}
        </div>
      }
    >
      {clean && (
        <>
          <ChangesSummary changes={clean.changes} report={report} />
          <PreviewTable
            preview={clean.preview}
            report={report}
            rowCount={clean.changes.rowCount}
          />
        </>
      )}
    </CleanForm>
  );
}
