import { createPublicKey, randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { finishUpload, startUpload } from "@/app/reports/actions";
import { MAX_UPLOAD_BYTES } from "@/lib/upload";
import { prisma } from "@/server/data/client";
import { getDataset } from "@/server/data/datasets";
import { env } from "@/server/env";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/server/session", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("sent to the login page");
    return { id: session.userId };
  },
}));

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const file = { name: "orders.csv", size: 1234 };

beforeAll(() =>
  prisma.user.createMany({
    data: [ana, ben].map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  }),
);
beforeEach(() => {
  session.userId = ana;
});
afterAll(async () => {
  const users = [ana, ben];
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test("allows the browser to send exactly this file", async () => {
  const upload = await startUpload(file);
  expect(await getDataset(ana, upload.datasetId)).toMatchObject({
    originalName: "orders.csv",
    sizeBytes: 1234,
    status: "awaiting_upload",
  });
  expect(upload.url).toBe(
    `${new URL(env.ENGINE_URL).origin}/datasets/${upload.datasetId}/original`,
  );

  const publicKey = createPublicKey(env.ENGINE_TOKEN_PRIVATE_KEY);
  const { payload } = await jwtVerify(upload.token, publicKey);
  expect(payload).toMatchObject({
    scope: "upload",
    dataset_id: upload.datasetId,
    max_bytes: 1234,
  });
});

test("refuses files that the form would refuse", async () => {
  for (const wrong of [
    { name: "orders.xlsx", size: 1 },
    { name: "orders.csv", size: 0 },
    { name: "orders.csv", size: 1.5 },
    { name: "orders.csv", size: MAX_UPLOAD_BYTES + 1 },
  ]) {
    await expect(startUpload(wrong)).rejects.toThrow();
  }
});

test("only the owner can finish an upload, and only once", async () => {
  const { datasetId } = await startUpload(file);

  session.userId = ben;
  await expect(finishUpload(datasetId)).rejects.toThrow("no upload");
  expect((await getDataset(ana, datasetId))?.status).toBe("awaiting_upload");

  session.userId = ana;
  await finishUpload(datasetId);
  expect((await getDataset(ana, datasetId))?.status).toBe("uploaded");
  await expect(finishUpload(datasetId)).rejects.toThrow("no upload");
});

test("visitors cannot start or finish an upload", async () => {
  session.userId = null;
  await expect(startUpload(file)).rejects.toThrow("login");
  await expect(finishUpload(randomUUID())).rejects.toThrow("login");
});
