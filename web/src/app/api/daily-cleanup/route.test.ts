import { beforeEach, expect, test, vi } from "vitest";

import { POST } from "@/app/api/daily-cleanup/route";
import { cleanUpDaily } from "@/server/daily-cleanup";

const env = vi.hoisted(() => ({
  CRON_SECRET: undefined as string | undefined,
}));
vi.mock("@/server/env", () => ({ env }));
vi.mock("@/server/daily-cleanup", () => ({ cleanUpDaily: vi.fn() }));

const secret = "s".repeat(32);

beforeEach(() => {
  env.CRON_SECRET = secret;
  vi.mocked(cleanUpDaily).mockReset().mockResolvedValue({ found: 2, left: 0 });
  vi.spyOn(console, "info").mockImplementation(() => {});
});

function ask(authorization?: string) {
  const headers = new Headers(authorization ? { authorization } : {});
  const address = "http://localhost/api/daily-cleanup";
  return POST(new Request(address, { method: "POST", headers }));
}

test("runs for a request with the secret", async () => {
  const response = await ask(`Bearer ${secret}`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ found: 2, left: 0 });
});

test("does nothing without the right secret", async () => {
  for (const wrong of [undefined, "", secret, "Bearer ", `Bearer ${secret}x`]) {
    expect((await ask(wrong)).status).toBe(401);
  }
  expect(cleanUpDaily).not.toHaveBeenCalled();
});

test("nobody can start it when no secret is set", async () => {
  env.CRON_SECRET = undefined;
  for (const guess of [undefined, "Bearer ", "Bearer undefined"]) {
    expect((await ask(guess)).status).toBe(401);
  }
  expect(cleanUpDaily).not.toHaveBeenCalled();
});

test("an incomplete run counts as failed", async () => {
  vi.mocked(cleanUpDaily).mockResolvedValue({ found: 2, left: 1 });
  expect((await ask(`Bearer ${secret}`)).status).toBe(503);
});
