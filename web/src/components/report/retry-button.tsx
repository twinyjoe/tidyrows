"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { retryAnalysis } from "@/app/reports/actions";
import { Button } from "@/components/ui/button";
import { WakingUp } from "@/components/waking-up";
import { useWakeUp } from "@/lib/use-wake-up";

export function RetryButton({ datasetId }: { datasetId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const { isWaking, wakeUp } = useWakeUp();

  function retry() {
    setFailed(false);
    startTransition(async () => {
      const started = await wakeUp()
        .then(() => retryAnalysis(datasetId))
        .catch(() => false);
      if (started) router.refresh();
      else setFailed(true);
    });
  }

  return (
    <>
      <Button size="lg" onClick={retry} disabled={pending}>
        Try again
      </Button>
      {isWaking && (
        <p role="status" className="order-last basis-full">
          <WakingUp />
        </p>
      )}
      {failed && (
        <p role="alert" className="text-destructive">
          That did not work. Wait a moment, then try again.
        </p>
      )}
    </>
  );
}
