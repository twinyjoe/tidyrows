"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { retryAnalysis } from "@/app/reports/actions";
import { Button } from "@/components/ui/button";

export function RetryButton({ datasetId }: { datasetId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function retry() {
    setFailed(false);
    startTransition(async () => {
      const started = await retryAnalysis(datasetId).catch(() => false);
      if (started) router.refresh();
      else setFailed(true);
    });
  }

  return (
    <>
      <Button size="lg" onClick={retry} disabled={pending}>
        Try again
      </Button>
      {failed && (
        <p role="alert" className="text-destructive">
          That did not work. Wait a moment, then try again.
        </p>
      )}
    </>
  );
}
