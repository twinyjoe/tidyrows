"use client";

import { Trash2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { deleteReport } from "@/app/reports/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useIsReady } from "@/lib/use-is-ready";

/** The heading of the list, which gets the focus once a report is gone. */
export const LIST_HEADING_ID = "your-reports";

/** Asks first, because a deleted report cannot come back. */
export function DeleteButton({
  datasetId,
  fileName,
  iconOnly = false,
}: {
  datasetId: string;
  fileName: string;
  iconOnly?: boolean;
}) {
  const isReady = useIsReady();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const confirmed = useRef(false);

  // This button goes away with its report. Without this, keyboard users would
  // start again from the top of the page.
  useEffect(
    () => () => {
      if (confirmed.current) document.getElementById(LIST_HEADING_ID)?.focus();
    },
    [],
  );

  function confirm() {
    setFailed(false);
    confirmed.current = true;
    startTransition(async () => {
      try {
        await deleteReport(datasetId);
      } catch (error) {
        // Next.js uses an error to go to the list.
        unstable_rethrow(error);
        confirmed.current = false;
        setFailed(true);
      }
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setFailed(false);
        setOpen(next);
      }}
    >
      <AlertDialogTrigger
        disabled={!isReady}
        render={
          iconOnly ? (
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={`Delete ${fileName}`}
            />
          ) : (
            <Button variant="outline" size="lg" />
          )
        }
      >
        <Trash2 aria-hidden />
        {!iconOnly && "Delete report"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this report?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            This deletes the report and the uploaded copy of {fileName}. It
            cannot be undone. The file on your own computer stays.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed && (
          <p role="alert" className="text-destructive text-sm">
            That did not work. Wait a moment, then try again.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <Button
            variant="destructive"
            size="lg"
            onClick={confirm}
            disabled={pending}
          >
            {pending ? "Deleting…" : "Delete report"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
