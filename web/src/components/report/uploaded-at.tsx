"use client";

import { formatDateTime } from "@/lib/format";
import { useIsReady } from "@/lib/use-is-ready";

/**
 * When a file was uploaded, in the reader's own time zone. The server does not
 * know that zone, so its first version of the page shows UTC.
 */
export function UploadedAt({ date }: { date: Date }) {
  const isReady = useIsReady();
  return (
    <time dateTime={date.toISOString()}>
      {formatDateTime(date, isReady ? undefined : "UTC")}
    </time>
  );
}
