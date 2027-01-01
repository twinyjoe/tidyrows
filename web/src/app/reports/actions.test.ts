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
  cleanFile,
  deleteReport,
  finishUpload,
  retryAnalysis,
  shareReport,
  startDownload,
  startUpload,
  stopSharing,
} from "@/app/reports/actions";
import { MAX_STORED_BYTES, MAX_UPLOAD_BYTES } from "@/lib/upload";
import { prisma } from "@/server/data/client";
import { saveCleanRun } from "@/server/data/clean-runs";
import { getDataset, saveReport } from "@/server/data/datasets";
import { getShareToken } from "@/server/data/share-links";
import { changesSchema } from "@/server/engine/cleaning";
import { reportSchema } from "@/server/engine/report";
import { env } from "@/server/env";

import cleanRun from "../../../../contracts/clean-run.json";
import report from "../../../../contracts/report.json";

const session = vi.hoisted(() => ({ userId: null as string | null }));

// The engine is always awake here.
vi.mock("@/server/engine/health", () => ({ isEngineUp: async () => true }));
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
const cleo = `test-cleo-${randomUUID()}`;
const file = { name: "orders.csv", size: 1234 };

beforeAll(() =>
  prisma.user.createMany({
    data: [ana, ben, cleo].map((id) => ({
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
  const users = [ana, ben, cleo];
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

/** Starts an upload that surely fits into the account. */
async function startSmall() {
  const started = await startUpload(file);
  if ("freeBytes" in started) throw new Error("There is no room.");
  return started;
}

test("allows the browser to send exactly this file", async () => {
  const upload = await startSmall();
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

test("says how much room is left when a file does not fit", async () => {
  // One file may not be as large as all files together.
  const quarter = { name: "quarter.csv", size: MAX_STORED_BYTES / 4 };
  session.userId = cleo;
  for (const size of [1, quarter.size, quarter.size, quarter.size]) {
    expect(await startUpload({ ...quarter, size })).toHaveProperty("token");
  }
  expect(await startUpload(quarter)).toEqual({ freeBytes: quarter.size - 1 });
  expect(await prisma.dataset.count({ where: { userId: cleo } })).toBe(4);

  // The files of one person take no room from another.
  session.userId = ben;
  expect(await startUpload(quarter)).toHaveProperty("token");
});

test("only the owner can finish an upload, and only once", async () => {
  const { datasetId } = await startSmall();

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
  const { datasetId } = await startSmall();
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
  const { datasetId } = await startSmall();
  session.userId = ben;
  await retryAnalysis(datasetId);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("only the owner can delete a report", async () => {
  const { datasetId } = await startSmall();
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
  const { datasetId } = await startSmall();
  session.userId = ben;
  await cancelUpload(datasetId);
  expect(await getDataset(ana, datasetId)).not.toBeNull();

  session.userId = ana;
  await cancelUpload(datasetId);
  expect(await getDataset(ana, datasetId)).toBeNull();
  await expect(finishUpload(datasetId)).rejects.toThrow("no upload");

  const finished = await startSmall();
  await finishUpload(finished.datasetId);
  await cancelUpload(finished.datasetId);
  expect(await getDataset(ana, finished.datasetId)).not.toBeNull();
});

test("only the owner can share a report and turn the link off", async () => {
  const { datasetId } = await startSmall();
  await finishUpload(datasetId);
  await saveReport(ana, datasetId, reportSchema.parse(report));

  session.userId = ben;
  await expect(shareReport(datasetId)).rejects.toThrow("no such report");
  expect(await getShareToken(ana, datasetId)).toBeNull();

  session.userId = ana;
  await shareReport(datasetId);
  const token = await getShareToken(ana, datasetId);
  expect(token).not.toBeNull();
  expect(revalidatePath).toHaveBeenCalledWith(`/reports/${datasetId}`);

  session.userId = ben;
  await stopSharing(datasetId);
  expect(await getShareToken(ana, datasetId)).toBe(token);

  session.userId = ana;
  await stopSharing(datasetId);
  expect(await getShareToken(ana, datasetId)).toBeNull();
});

const fixes = { spaces: true, duplicates: true, markers: [], columns: {} };

test("only the owner can clean a file and download the result", async () => {
  const { datasetId } = await startSmall();
  await finishUpload(datasetId);
  await saveReport(ana, datasetId, reportSchema.parse(report));
  const engine = vi.mocked(globalThis.fetch).mockClear();

  session.userId = ben;
  await expect(cleanFile(datasetId, fixes)).rejects.toThrow("no such file");
  expect(engine).not.toHaveBeenCalled();

  session.userId = ana;
  const runId = await cleanFile(datasetId, fixes);
  expect(engine).toHaveBeenCalledTimes(1);
  // There is nothing to download yet.
  await expect(startDownload(datasetId, runId)).rejects.toThrow("no such");
  const changes = changesSchema.parse(cleanRun.done.changes);
  await saveCleanRun(ana, datasetId, runId, changes);

  session.userId = ben;
  await expect(startDownload(datasetId, runId)).rejects.toThrow("no such");

  session.userId = ana;
  const { url, token } = await startDownload(datasetId, runId);
  expect(url).toBe(
    `${new URL(env.ENGINE_URL).origin}/datasets/${datasetId}/runs/${runId}/file`,
  );
  const publicKey = createPublicKey(env.ENGINE_TOKEN_PRIVATE_KEY);
  const { payload } = await jwtVerify(token, publicKey);
  expect(payload).toMatchObject({
    scope: "download",
    dataset_id: datasetId,
    run_id: runId,
  });
});

test("refuses fixes in a wrong shape before asking the engine", async () => {
  for (const wrong of [
    {},
    { ...fixes, extra: true },
    { ...fixes, columns: { first: {} } },
    { ...fixes, columns: { "01": {} } },
    { ...fixes, columns: { 0: { dates: "guess" } } },
    { ...fixes, columns: { 0: { missing: { action: "text", text: " " } } } },
  ]) {
    await expect(cleanFile(randomUUID(), wrong as never)).rejects.toThrow();
  }
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("visitors cannot upload, delete, clean or share", async () => {
  session.userId = null;
  await expect(startUpload(file)).rejects.toThrow("login");
  await expect(finishUpload(randomUUID())).rejects.toThrow("login");
  await expect(retryAnalysis(randomUUID())).rejects.toThrow("login");
  await expect(deleteReport(randomUUID())).rejects.toThrow("login");
  await expect(cancelUpload(randomUUID())).rejects.toThrow("login");
  await expect(cleanFile(randomUUID(), fixes)).rejects.toThrow("login");
  await expect(shareReport(randomUUID())).rejects.toThrow("login");
  await expect(stopSharing(randomUUID())).rejects.toThrow("login");
  await expect(startDownload(randomUUID(), randomUUID())).rejects.toThrow(
    "login",
  );
});
