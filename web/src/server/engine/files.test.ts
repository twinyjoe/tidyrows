import { createPublicKey } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";

import { deleteEngineFiles } from "@/server/engine/files";
import { env } from "@/server/env";

afterEach(() => {
  vi.restoreAllMocks();
});

test("asks with a token that only deletes this dataset", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 204 }));
  await deleteEngineFiles("a");

  const [url, options] = fetch.mock.calls[0]!;
  expect(String(url)).toMatch(/\/datasets\/a$/);
  expect(options?.method).toBe("DELETE");

  const { authorization } = options?.headers as { authorization: string };
  const { payload } = await jwtVerify(
    authorization.replace("Bearer ", ""),
    createPublicKey(env.ENGINE_TOKEN_PRIVATE_KEY),
  );
  expect(payload).toMatchObject({ scope: "delete", dataset_id: "a" });
});
