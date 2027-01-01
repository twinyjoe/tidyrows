import { z } from "zod";

const healthSchema = z.object({ engine: z.enum(["up", "down"]) });

const PAUSE_MS = 2000;
/** Waking up takes about a minute, so after this something else is wrong. */
const WAIT_FOR_MS = 3 * 60_000;

/** The engine did not wake up in time. */
export class EngineAsleepError extends Error {}

/**
 * Waits in the browser until the engine answers, which also wakes it up. Call
 * this before asking for a token, or the token could run out during the wait.
 */
export async function waitForEngine({
  onWaiting,
  signal,
}: {
  /** Called when the engine turns out to be asleep. */
  onWaiting: () => void;
  signal: AbortSignal;
}) {
  const endsAt = Date.now() + WAIT_FOR_MS;
  while (!(await isEngineUp(signal))) {
    if (Date.now() >= endsAt) throw new EngineAsleepError();
    onWaiting();
    await pause(signal);
  }
}

/** Fails if the web app itself cannot be reached. */
async function isEngineUp(signal: AbortSignal) {
  const response = await fetch("/api/health", { cache: "no-store", signal });
  const health = healthSchema.safeParse(
    await response.json().catch(() => null),
  );
  return health.data?.engine === "up";
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, PAUSE_MS);
    signal.addEventListener("abort", stop, { once: true });
  });
}
