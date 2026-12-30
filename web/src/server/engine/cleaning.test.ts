import { createPublicKey } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";

import { cleanOptionsSchema } from "@/lib/cleaning";
import {
  cleanEngineSample,
  getEngineCleanRun,
  getEnginePreview,
  startEngineCleaning,
} from "@/server/engine/cleaning";
import { env } from "@/server/env";

import options from "../../../../contracts/clean-options.json";
import contract from "../../../../contracts/clean-run.json";
import sample from "../../../../contracts/clean-sample.json";
import preview from "../../../../contracts/preview.json";

afterEach(() => {
  vi.restoreAllMocks();
});

/** What the engine received, with the claims of the token. */
async function request(fetch: {
  mock: { calls: Parameters<typeof globalThis.fetch>[] };
}) {
  const [url, init] = fetch.mock.calls.at(-1)!;
  const { authorization } = init?.headers as { authorization: string };
  const { payload } = await jwtVerify(
    authorization.replace("Bearer ", ""),
    createPublicKey(env.ENGINE_TOKEN_PRIVATE_KEY),
  );
  return {
    call: `${init?.method} ${new URL(String(url)).pathname}`,
    body: init?.body,
    claims: [payload.scope, payload.dataset_id, payload.run_id],
  };
}

test("sends the options agreed in contracts/clean-options.json", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 202 }));
  await startEngineCleaning("a", "r", cleanOptionsSchema.parse(options));

  const { call, body, claims } = await request(fetch);
  expect(call).toBe("POST /datasets/a/runs/r");
  expect(JSON.parse(String(body))).toEqual(options);
  expect(claims).toEqual(["clean", "a", "r"]);
});

test("reads every state agreed in contracts/clean-run.json", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  for (const state of [contract.none, contract.running, contract.done]) {
    fetch.mockResolvedValueOnce(Response.json(state));
    expect(await getEngineCleanRun("a", "r")).toEqual(state);
  }
  expect(await request(fetch)).toMatchObject({
    call: "GET /datasets/a/runs/r",
    claims: ["status", "a", "r"],
  });

  fetch.mockResolvedValueOnce(Response.json(contract.failed));
  expect(await getEngineCleanRun("a", "r")).toEqual({
    status: "failed",
    error: { code: "MIXED_CURRENCIES", details: { column: 3 } },
  });
});

test("reads the preview agreed in contracts/preview.json", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json(preview));
  expect(await getEnginePreview("a", "r")).toEqual(preview);
  expect(await request(fetch)).toMatchObject({
    call: "GET /datasets/a/runs/r/preview",
    claims: ["preview", "a", "r"],
  });
});

test("reads the answer agreed in contracts/clean-sample.json", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json(sample));
  const fixes = cleanOptionsSchema.parse(options);
  expect(await cleanEngineSample(fixes)).toEqual(sample);

  const { call, body, claims } = await request(fetch);
  expect(call).toBe("POST /datasets/sample/clean");
  expect(JSON.parse(String(body))).toEqual(options);
  // No run, because nothing is stored.
  expect(claims).toEqual(["clean", "sample", undefined]);
});
