"use client";

import { useEffect } from "react";

/**
 * Wakes the engine while someone is still reading, so that they wait less
 * later. It shows nothing and does not wait for the answer.
 */
export function WakeEngine() {
  useEffect(() => {
    fetch("/api/health", { cache: "no-store" }).catch(() => {});
  }, []);
  return null;
}
