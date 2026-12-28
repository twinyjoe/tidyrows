import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";

import { isEngineUp } from "@/server/engine/health";

import contract from "../../../../contracts/health.json";

/** Runs a stand-in engine that always gives one answer. */
async function askEngine(status: number, body: string) {
  const server = createServer((_request, response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  try {
    return await isEngineUp(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("accepts the message agreed in contracts/health.json", async () => {
  expect(await askEngine(200, JSON.stringify(contract))).toBe(true);
});

test("treats any other answer as down", async () => {
  expect(await askEngine(200, '{"status":"starting"}')).toBe(false);
  expect(await askEngine(200, "not json")).toBe(false);
  expect(await askEngine(500, JSON.stringify(contract))).toBe(false);
});

test("treats no answer as down", async () => {
  // Nothing listens on port 1.
  expect(await isEngineUp("http://127.0.0.1:1")).toBe(false);
});
