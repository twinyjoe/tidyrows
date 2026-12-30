import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";

import {
  createEngineToken,
  createRunToken,
  createUploadToken,
} from "@/server/engine/token";

import runContract from "../../../../contracts/run-token.json";
import contract from "../../../../contracts/token.json";
import uploadContract from "../../../../contracts/upload-token.json";

const { privateKey } = generateKeyPairSync("ed25519");
const publicKey = createPublicKey(privateKey);

/** Sets the clock, so that the expiry time can be compared exactly. */
function setTime(seconds: number) {
  vi.useFakeTimers({ now: seconds * 1000, toFake: ["Date"] });
}
afterEach(() => {
  vi.useRealTimers();
});

test("creates the token agreed in contracts/token.json", async () => {
  setTime(contract.exp - 60);
  const token = await createEngineToken("analyze", "sample", privateKey);
  const { payload, protectedHeader } = await jwtVerify(token, publicKey);

  expect(payload).toEqual(contract);
  expect(protectedHeader).toEqual({ alg: "EdDSA" });
});

test("creates the token agreed in contracts/run-token.json", async () => {
  setTime(runContract.exp - 60);
  const { dataset_id, run_id } = runContract;
  const token = await createRunToken("preview", dataset_id, run_id, privateKey);
  const { payload } = await jwtVerify(token, publicKey);

  expect(payload).toEqual(runContract);
});

test("creates the token agreed in contracts/upload-token.json", async () => {
  setTime(uploadContract.exp - 5 * 60);
  const { dataset_id, max_bytes } = uploadContract;
  const token = await createUploadToken(dataset_id, max_bytes, privateKey);
  const { payload } = await jwtVerify(token, publicKey);

  expect(payload).toEqual(uploadContract);
});
