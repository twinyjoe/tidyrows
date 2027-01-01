import { useEffect, useRef, useState } from "react";

import { waitForEngine } from "@/lib/engine";

/** For a button that needs the engine. Leaving the page stops the wait. */
export function useWakeUp() {
  const [isWaking, setIsWaking] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);

  async function wakeUp() {
    const controller = new AbortController();
    cancel.current = controller;
    try {
      await waitForEngine({
        onWaiting: () => setIsWaking(true),
        signal: controller.signal,
      });
    } finally {
      setIsWaking(false);
    }
  }
  return { isWaking, wakeUp };
}
