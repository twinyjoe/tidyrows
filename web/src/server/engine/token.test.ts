import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createEngineToken } from "@/server/engine/token";

import contract from "../../../../contracts/token.json";

const { privateKey } = generateKeyPairSync("ed25519");
const publicKey = createPublicKey(privateKey);
const now = contract.exp - 60;

beforeEach(() => {
  vi.useFakeTimers({ now: now * 1000, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

test("creates the token agreed in contracts/token.json", async () => {
  const token = await createEngineToken("analyze", "sample", privateKey);
  const { payload, protectedHeader } = await jwtVerify(token, publicKey);

  expect(payload).toEqual(contract);
  expect(protectedHeader).toEqual({ alg: "EdDSA" });
});

test("gives uploads 5 minutes", async () => {
  const token = await createEngineToken("upload", "a", privateKey);
  const { payload } = await jwtVerify(token, publicKey);

  expect(payload).toMatchObject({ scope: "upload", dataset_id: "a" });
  expect(payload.exp).toBe(now + 5 * 60);
});
