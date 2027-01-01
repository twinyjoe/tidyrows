"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { cancelUpload, finishUpload, startUpload } from "@/app/reports/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { WakingUp } from "@/components/waking-up";
import { EngineAsleepError, waitForEngine } from "@/lib/engine";
import { formatBytes } from "@/lib/format";
import {
  FILE_ENDINGS,
  fileProblem,
  KEEP_FILES_DAYS,
  MAX_UPLOAD_BYTES,
  noRoomText,
  sendFile,
  UploadError,
  uploadErrorText,
} from "@/lib/upload";
import { useIsReady } from "@/lib/use-is-ready";
import { cn } from "@/lib/utils";

type State =
  | { step: "choose"; problem?: string }
  | { step: "sending"; file: File; sentBytes: number; isWaking?: boolean }
  | { step: "failed"; file: File; problem: string };

export function UploadArea() {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "choose" });
  const cancel = useRef<AbortController | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const shownStep = useRef(state.step);

  // The button that was used is gone in the next step. Without this, keyboard
  // users would start again from the top of the page.
  useEffect(() => {
    if (shownStep.current !== state.step) area.current?.focus();
    shownStep.current = state.step;
  }, [state.step]);

  // Leaving the page stops the upload.
  useEffect(() => () => cancel.current?.abort(), []);

  async function upload(file: File) {
    const problem = fileProblem(file);
    if (problem) {
      setState({ step: "choose", problem: `${file.name}: ${problem}` });
      return;
    }

    const controller = new AbortController();
    cancel.current = controller;
    setState({ step: "sending", file, sentBytes: 0 });
    let datasetId: string | undefined;
    try {
      // Before anything else, because a full minute of waiting would use up
      // much of the time in which the upload has to start.
      await waitForEngine({
        onWaiting: () =>
          setState({ step: "sending", file, sentBytes: 0, isWaking: true }),
        signal: controller.signal,
      });
      setState({ step: "sending", file, sentBytes: 0 });
      const started = await startUpload({ name: file.name, size: file.size });
      if ("freeBytes" in started) {
        const problem = noRoomText(file.size, started.freeBytes);
        setState({ step: "choose", problem: `${file.name}: ${problem}` });
        return;
      }
      const { url, token } = started;
      datasetId = started.datasetId;
      controller.signal.throwIfAborted();
      await sendFile({
        file,
        url,
        token,
        signal: controller.signal,
        onProgress: (sentBytes) =>
          setState({ step: "sending", file, sentBytes }),
      });
      await finishUpload(datasetId);
      router.push(`/reports/${datasetId}`);
    } catch (error) {
      // Nobody has to wait for this. If it fails, the list cleans up later.
      if (datasetId) cancelUpload(datasetId).catch(() => {});
      if (controller.signal.aborted) {
        setState({ step: "choose" });
        return;
      }
      const code =
        error instanceof EngineAsleepError
          ? "ENGINE_ASLEEP"
          : error instanceof UploadError
            ? error.code
            : null;
      setState({ step: "failed", file, problem: uploadErrorText(code) });
    }
  }

  return (
    <div
      ref={area}
      tabIndex={-1}
      role="group"
      aria-label="Upload a file"
      className="flex w-full flex-col items-start bg-card gap-4 rounded-xl border border-input border-dashed p-6 outline-none"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        // Without this, the browser would open the file and leave the page.
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file && state.step !== "sending") upload(file);
      }}
    >
      {state.step === "choose" && (
        <>
          <p>
            Drop a CSV file here, or choose one. It can be up to{" "}
            {formatBytes(MAX_UPLOAD_BYTES)}. It is deleted after{" "}
            {KEEP_FILES_DAYS} days, and its report stays.
          </p>
          <Problem text={state.problem} />
          <FilePicker label="Upload CSV" onFile={upload} />
        </>
      )}
      {state.step === "sending" && (
        <Sending
          file={state.file}
          sentBytes={state.sentBytes}
          isWaking={state.isWaking}
          onCancel={() => cancel.current?.abort()}
        />
      )}
      {state.step === "failed" && (
        <>
          <p className="font-medium break-all">{state.file.name}</p>
          <Problem text={state.problem} />
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={() => upload(state.file)}>
              Try again
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={() => setState({ step: "choose" })}
            >
              Choose another file
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Problem({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-destructive break-words">
      {text}
    </p>
  );
}

function FilePicker({
  label,
  onFile,
}: {
  label: string;
  onFile: (file: File) => void;
}) {
  const isReady = useIsReady();
  return (
    // The real input is hidden but still takes the keyboard focus.
    <label
      className={cn(
        buttonVariants({ size: "lg" }),
        "has-disabled:pointer-events-none has-disabled:opacity-50 has-focus-visible:border-ring has-focus-visible:ring-ring/50 cursor-pointer has-focus-visible:ring-3",
      )}
    >
      {label}
      <input
        type="file"
        disabled={!isReady}
        accept={FILE_ENDINGS.join()}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Allows choosing the same file again after fixing it.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

function Sending({
  file,
  sentBytes,
  isWaking = false,
  onCancel,
}: {
  file: File;
  sentBytes: number;
  /** Nothing is sent before the engine is awake. */
  isWaking?: boolean;
  onCancel: () => void;
}) {
  const percent = Math.floor((sentBytes / file.size) * 100);
  return (
    <>
      <p role="status" className="font-medium break-all">
        Uploading {file.name}
      </p>
      <div className="flex w-full flex-col gap-2">
        <div
          role="progressbar"
          aria-label="Upload"
          aria-valuenow={percent}
          className="bg-muted h-2 w-full overflow-hidden rounded-full"
        >
          <div className="bg-primary h-full" style={{ width: `${percent}%` }} />
        </div>
        <p
          role={isWaking ? "status" : undefined}
          className="text-muted-foreground text-sm tabular-nums"
        >
          {isWaking ? (
            <WakingUp />
          ) : percent < 100 ? (
            `${percent}%, ${formatBytes(sentBytes)} of ${formatBytes(file.size)}`
          ) : (
            "Sent. Saving the file…"
          )}
        </p>
      </div>
      <Button variant="outline" size="lg" onClick={onCancel}>
        Cancel
      </Button>
    </>
  );
}
