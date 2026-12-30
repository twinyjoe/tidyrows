"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export function DownloadButton({
  onDownload,
  disabled,
}: {
  onDownload: () => Promise<void>;
  disabled: boolean;
}) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function download() {
    setState("busy");
    try {
      await onDownload();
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
        disabled={disabled || state === "busy"}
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
