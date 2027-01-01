"use client";

import { useEffect, useState } from "react";

const LONGER_THAN_USUAL_MS = 2 * 60_000;

/** Words for a page that waits for the engine. Put them in a status. */
export function WakingUp() {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), LONGER_THAN_USUAL_MS);
    return () => clearTimeout(timer);
  }, []);
  return isLate
    ? "The checker still does not answer. This page keeps trying, or you can come back later."
    : "Waking up the checker. This can take a minute. The page then continues by itself.";
}
