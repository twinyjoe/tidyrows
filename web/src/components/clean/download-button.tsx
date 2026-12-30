"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { startDownload } from "@/app/reports/actions";
import { Button } from "@/components/ui/button";
import { cleanFileName, downloadFile } from "@/lib/download";

export function DownloadButton({
  datasetId,
  runId,
  fileName,
  disabled,
}: {
  datasetId: string;
  /** The run whose clean file the preview shows. */
  runId?: string;
  /** The name of the original file. */
  fileName: string;
  disabled: boolean;
}) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function download() {
    if (!runId) return;
    setState("busy");
    try {
      const allowed = await startDownload(datasetId, runId);
      await downloadFile(allowed, cleanFileName(fileName));
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        disabled={disabled || !runId || state === "busy"}
        onClick={download}
      >
        <Download aria-hidden />
        {state === "busy" ? "Downloading…" : "Download clean file"}
      </Button>
      {state === "failed" && !disabled && (
        <p role="alert" className="text-destructive basis-full text-sm">
          The download did not work. Try again. If it still fails, update the
          preview first.
        </p>
      )}
    </>
  );
}
