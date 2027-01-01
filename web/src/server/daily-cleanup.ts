import { KEEP_FILES_DAYS } from "@/lib/upload";
import { saveResult } from "@/server/analysis";
import { listLeftovers } from "@/server/data/cleanup";
import { getDataset } from "@/server/data/datasets";
import {
  deleteDataset,
  deleteOnlyFile,
  discardUpload,
  UNFINISHED_FOR_MS,
} from "@/server/deletion";
import { wakeEngine } from "@/server/engine/health";

const KEEP_FILES_MS = KEEP_FILES_DAYS * 24 * 60 * 60 * 1000;

// Vercel stops the whole run after 5 minutes. Waking the engine takes about one.
const WAKE_FOR_MS = 2 * 60 * 1000;
const WORK_FOR_MS = 2 * 60 * 1000;

/** The engine has little processor time, so it gets a few requests at a time. */
const AT_ONCE = 5;

/**
 * Deletes old files and keeps their reports, and removes uploads that never
 * finished. Anything that does not work today is found again tomorrow, so a
 * missed, repeated or stopped run does no harm. Gives how much there was to do,
 * and how much of it is left.
 */
export async function cleanUpDaily() {
  const before = {
    upload: new Date(Date.now() - UNFINISHED_FOR_MS),
    file: new Date(Date.now() - KEEP_FILES_MS),
  };
  const leftovers = await listLeftovers(before);
  const found = leftovers.length;
  // On most days the engine can stay asleep.
  if (found === 0) return { found, left: 0 };
  if (!(await wakeEngine(WAKE_FOR_MS))) return { found, left: found };

  const endsAt = Date.now() + WORK_FOR_MS;
  for (let i = 0; i < found && Date.now() < endsAt; i += AT_ONCE) {
    const results = await Promise.allSettled(
      leftovers.slice(i, i + AT_ONCE).map(cleanUp),
    );
    for (const result of results) {
      if (result.status === "fulfilled") continue;
      console.error("A file could not be cleaned up:", result.reason);
    }
  }
  return { found, left: (await listLeftovers(before)).length };
}

async function cleanUp({
  id,
  userId,
  status,
}: Awaited<ReturnType<typeof listLeftovers>>[number]) {
  if (status === "awaiting_upload") return discardUpload(userId, id);

  // The report may be finished without anyone having come back for it.
  if (status === "analyzing") await saveResult(userId, id);

  // Its owner may have changed something since the list was made.
  const dataset = await getDataset(userId, id);
  switch (dataset?.status) {
    case "analyzing":
      return;
    case "ready":
      return deleteOnlyFile(userId, id);
    default:
      // Without a report there is nothing to keep.
      return deleteDataset(userId, id);
  }
}
