import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { EngineAsleepError, waitForEngine } from "@/lib/engine";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const health = (engine: "up" | "down", database = "up") =>
  Response.json({ status: "", database, engine }, { status: 503 });

/** Starts waiting, and notes how it goes. */
function start() {
  const controller = new AbortController();
  const onWaiting = vi.fn();
  const ended = waitForEngine({ onWaiting, signal: controller.signal }).then(
    () => "awake",
    (error: unknown) => error,
  );
  return { controller, onWaiting, ended };
}

test("goes on at once when the engine is awake", async () => {
  // Only the engine matters here, not what else is down.
  const ask = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(health("up", "down"));
  const { onWaiting, ended } = start();
  expect(await ended).toBe("awake");
  expect(ask).toHaveBeenCalledTimes(1);
  expect(onWaiting).not.toHaveBeenCalled();
});

test("keeps asking until the engine is awake", async () => {
  const ask = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(health("down"))
    .mockResolvedValueOnce(new Response("<html>", { status: 504 }))
    .mockResolvedValueOnce(health("up"));
  const { onWaiting, ended } = start();
  await vi.advanceTimersByTimeAsync(5000);
  expect(await ended).toBe("awake");
  expect(ask).toHaveBeenCalledTimes(3);
  expect(onWaiting).toHaveBeenCalled();
});

test("gives up after a few minutes", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => health("down"));
  const { ended } = start();
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  expect(await ended).toBeInstanceOf(EngineAsleepError);
});

test("fails when the web app itself cannot be reached", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  expect(await start().ended).toBeInstanceOf(TypeError);
});

test("stops at once when it is cancelled", async () => {
  const ask = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => health("down"));
  const { controller, ended } = start();
  await vi.advanceTimersByTimeAsync(100);
  controller.abort();
  expect(await ended).toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(ask).toHaveBeenCalledTimes(1);
});
