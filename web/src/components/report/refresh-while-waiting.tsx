"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

const EVERY_MS = 2000;

/** Loads the page's data again and again until the page stops showing this. */
export function RefreshWhileWaiting() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    // The page of a wide file can take longer than this to arrive. Asking again
    // before that would keep the server busy with answers nobody waits for.
    if (pending) return;
    const timer = setInterval(() => {
      // A tab in the background can wait until someone looks at it.
      if (document.visibilityState === "visible") {
        startTransition(() => router.refresh());
      }
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [router, pending]);
  return null;
}
