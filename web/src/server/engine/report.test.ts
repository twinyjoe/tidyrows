import { createPublicKey } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";

import { getSampleReport } from "@/server/engine/report";
import { env } from "@/server/env";

import errorContract from "../../../../contracts/error.json";
import contract from "../../../../contracts/report.json";

/** Replaces the engine with one fixed answer. */
function answer(status: number, body: unknown) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json(body, { status }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("reads every field agreed in contracts/report.json", async () => {
  answer(200, contract);
  expect(await getSampleReport()).toEqual(contract);
});

test("asks for the sample with a token for that alone", async () => {
  const fetch = answer(200, contract);
  await getSampleReport();

  const [url, options] = fetch.mock.calls[0]!;
  expect(String(url)).toBe(
    `${new URL(env.ENGINE_URL).origin}/datasets/sample/report`,
  );

  const authorization = new Headers(options?.headers).get("authorization");
  const { payload } = await jwtVerify(
    authorization!.replace("Bearer ", ""),
    createPublicKey(env.ENGINE_TOKEN_PRIVATE_KEY),
  );
  expect(payload).toMatchObject({ scope: "analyze", dataset_id: "sample" });
});

test("names the engine's error code", async () => {
  answer(422, errorContract);
  await expect(getSampleReport()).rejects.toThrow("422: ROW_LENGTH_MISMATCH");
});

test("rejects an answer that is not a report", async () => {
  answer(200, { ...contract, score: undefined });
  await expect(getSampleReport()).rejects.toThrow("score");

  answer(502, "not an engine error");
  await expect(getSampleReport()).rejects.toThrow("502: no error code");
});
