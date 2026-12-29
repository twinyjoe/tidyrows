import { createPublicKey, randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { revalidatePath } from "next/cache";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";

import {
  cancelUpload,
  deleteReport,
  finishUpload,
  retryAnalysis,
  startUpload,
} from "@/app/reports/actions";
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

// It works only inside a running Next.js server.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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
  // The engine accepts every job.
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(null, { status: 202 }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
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
  expect((await getDataset(ana, datasetId))?.status).toBe("analyzing");
  expect(revalidatePath).toHaveBeenCalledWith("/reports");
  await expect(finishUpload(datasetId)).rejects.toThrow("no upload");
});

test("an upload counts even if the check cannot start, which can be retried", async () => {
  const { datasetId } = await startUpload(file);
  const status = async () => (await getDataset(ana, datasetId))?.status;
  const engine = vi.mocked(globalThis.fetch);
  vi.spyOn(console, "error").mockImplementation(() => {});

  engine.mockRejectedValueOnce(new Error("no answer"));
  await finishUpload(datasetId);
  expect(await status()).toBe("uploaded");

  engine.mockRejectedValueOnce(new Error("no answer"));
  expect(await retryAnalysis(datasetId)).toBe(false);
  expect(await status()).toBe("uploaded");

  expect(await retryAnalysis(datasetId)).toBe(true);
  expect(await status()).toBe("analyzing");
});

test("another user cannot start a check", async () => {
  const { datasetId } = await startUpload(file);
  session.userId = ben;
  await retryAnalysis(datasetId);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("only the owner can delete a report", async () => {
  const { datasetId } = await startUpload(file);
  // `redirect` works by throwing.
  session.userId = ben;
  await expect(deleteReport(datasetId)).rejects.toThrow("NEXT_REDIRECT");
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(await getDataset(ana, datasetId)).not.toBeNull();

  session.userId = ana;
  await expect(deleteReport(datasetId)).rejects.toThrow("NEXT_REDIRECT");
  const count = await prisma.dataset.count({ where: { id: datasetId } });
  expect(count).toBe(0);
});

test("only the owner can cancel an upload, and only before it is finished", async () => {
  const { datasetId } = await startUpload(file);
  session.userId = ben;
  await cancelUpload(datasetId);
  expect(await getDataset(ana, datasetId)).not.toBeNull();

  session.userId = ana;
  await cancelUpload(datasetId);
  expect(await getDataset(ana, datasetId)).toBeNull();
  await expect(finishUpload(datasetId)).rejects.toThrow("no upload");

  const finished = await startUpload(file);
  await finishUpload(finished.datasetId);
  await cancelUpload(finished.datasetId);
  expect(await getDataset(ana, finished.datasetId)).not.toBeNull();
});

test("visitors cannot start or finish an upload, or delete a report", async () => {
  session.userId = null;
  await expect(startUpload(file)).rejects.toThrow("login");
  await expect(finishUpload(randomUUID())).rejects.toThrow("login");
  await expect(retryAnalysis(randomUUID())).rejects.toThrow("login");
  await expect(deleteReport(randomUUID())).rejects.toThrow("login");
  await expect(cancelUpload(randomUUID())).rejects.toThrow("login");
});
