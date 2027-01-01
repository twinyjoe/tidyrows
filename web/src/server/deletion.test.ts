import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";

import { MAX_STORED_BYTES } from "@/lib/upload";
import { loadReport, loadReportList, startAnalysis } from "@/server/analysis";
import { loadCleaning, startCleaning } from "@/server/cleaning";
import { prisma } from "@/server/data/client";
import {
  createDataset,
  markUploaded,
  NoRoomError,
} from "@/server/data/datasets";
import {
  createDatasetWithRoom,
  deleteDataset,
  discardUpload,
} from "@/server/deletion";
import { isEngineUp } from "@/server/engine/health";

import report from "../../../contracts/report.json";

// The engine is awake, except where a test says otherwise.
vi.mock("@/server/engine/health", () => ({
  isEngineUp: vi.fn(async () => true),
}));

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const cleo = `test-cleo-${randomUUID()}`;

beforeAll(() =>
  prisma.user.createMany({
    data: [ana, ben, cleo].map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  }),
);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  const users = [ana, ben, cleo];
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

function engineAnswers(status: number, body?: object) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockClear()
    .mockImplementation(
      async () => new Response(body ? JSON.stringify(body) : null, { status }),
    );
}

async function finishedReport() {
  const file = { originalName: "orders.csv", sizeBytes: 10 };
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  engineAnswers(202);
  await startAnalysis(ana, id);
  engineAnswers(200, { status: "done", report });
  await loadReport(ana, id);
  return id;
}

const inList = async (id: string) =>
  (await loadReportList(ana)).find((item) => item.id === id);

test("deletes the stored files, the report and the record", async () => {
  const id = await finishedReport();
  const engine = engineAnswers(204);
  await deleteDataset(ana, id);

  expect(engine).toHaveBeenCalledTimes(1);
  expect(await prisma.dataset.count({ where: { id } })).toBe(0);
  expect(await prisma.report.count({ where: { datasetId: id } })).toBe(0);
});

test("deletes the cleaning runs too, even one that is still going", async () => {
  const id = await finishedReport();
  const options = { spaces: true, duplicates: true, markers: [], columns: {} };
  engineAnswers(202);
  const runId = await startCleaning(ana, id, options);
  expect(runId).not.toBeNull();

  // While the stored files are still there, nobody can start or see a run.
  vi.spyOn(console, "error").mockImplementation(() => {});
  engineAnswers(500);
  await deleteDataset(ana, id);
  expect(await startCleaning(ana, id, options)).toBeNull();
  expect(await loadCleaning(ana, id)).toBeNull();

  engineAnswers(204);
  await deleteDataset(ana, id);
  expect(await prisma.cleanRun.count({ where: { datasetId: id } })).toBe(0);
});

test("another user can delete neither the record nor the files", async () => {
  const id = await finishedReport();
  const engine = engineAnswers(204);
  await deleteDataset(ben, id);
  await deleteDataset(ben, randomUUID());

  expect(engine).not.toHaveBeenCalled();
  expect((await loadReport(ana, id))?.report).toEqual(report);
});

test("keeps the record until the stored files are really gone", async () => {
  const id = await finishedReport();
  vi.spyOn(console, "error").mockImplementation(() => {});

  engineAnswers(500);
  await deleteDataset(ana, id);
  expect(await loadReport(ana, id)).toBeNull();
  // Opening the list tries again, and says so while it does not work.
  expect(await inList(id)).toMatchObject({ status: "deleting" });

  // Someone else's visit does not touch it.
  const engine = engineAnswers(204);
  await loadReportList(ben);
  expect(engine).not.toHaveBeenCalled();

  expect(await inList(id)).toBeUndefined();
  expect(await prisma.dataset.count({ where: { id } })).toBe(0);
});

const exists = async (id: string) =>
  (await prisma.dataset.count({ where: { id } })) === 1;

async function unfinishedUpload(hoursAgo: number) {
  const file = { originalName: "half.csv", sizeBytes: 10 };
  const { id } = await createDataset(ana, file);
  const createdAt = new Date(Date.now() - hoursAgo * 3_600_000);
  await prisma.dataset.update({ where: { id }, data: { createdAt } });
  return id;
}

test("a cancelled upload is removed, but never a file that arrived", async () => {
  const cancelled = await unfinishedUpload(0);
  const arrived = await finishedReport();
  const engine = engineAnswers(204);

  await discardUpload(ben, cancelled);
  await discardUpload(ana, arrived);
  expect(engine).not.toHaveBeenCalled();
  expect(await exists(cancelled)).toBe(true);
  expect(await exists(arrived)).toBe(true);

  await discardUpload(ana, cancelled);
  expect(engine).toHaveBeenCalledTimes(1);
  expect(await exists(cancelled)).toBe(false);
});

test("the owner's visit removes uploads unfinished for a day", async () => {
  const old = await unfinishedUpload(25);
  const recent = await unfinishedUpload(23);
  const arrived = await finishedReport();
  const engine = engineAnswers(204);

  await loadReportList(ben);
  expect(engine).not.toHaveBeenCalled();
  expect(await exists(old)).toBe(true);

  await loadReportList(ana);
  expect(engine).toHaveBeenCalledTimes(1);
  expect(await exists(old)).toBe(false);
  // It may still be arriving.
  expect(await exists(recent)).toBe(true);
  expect(await exists(arrived)).toBe(true);
});

test("a full account first loses uploads that stopped over an hour ago", async () => {
  const quarter = { originalName: "a.csv", sizeBytes: MAX_STORED_BYTES / 4 };
  const add = async (hoursAgo: number) => {
    const { id } = await createDataset(cleo, quarter);
    const createdAt = new Date(Date.now() - hoursAgo * 3_600_000);
    await prisma.dataset.update({ where: { id }, data: { createdAt } });
    return id;
  };
  const arrived = await add(2);
  await markUploaded(cleo, arrived);
  const stopped = await add(1.1);
  const recent = await add(0.9);

  // Nothing is deleted while there is room.
  const engine = engineAnswers(204);
  const last = await createDatasetWithRoom(cleo, quarter);
  expect(engine).not.toHaveBeenCalled();

  // Its file may still be stored, so it takes room until the engine answers.
  vi.spyOn(console, "error").mockImplementation(() => {});
  engineAnswers(503);
  await expect(createDatasetWithRoom(cleo, quarter)).rejects.toThrow(
    NoRoomError,
  );
  expect(await exists(stopped)).toBe(true);

  engineAnswers(204);
  await createDatasetWithRoom(cleo, quarter);
  expect(await exists(stopped)).toBe(false);
  for (const id of [arrived, recent, last.id]) {
    expect(await exists(id)).toBe(true);
  }
  await expect(createDatasetWithRoom(cleo, quarter)).rejects.toThrow(
    NoRoomError,
  );
});

test("deleting does not wait for a sleeping engine, and is finished later", async () => {
  const id = await finishedReport();
  const engine = engineAnswers(204);
  vi.mocked(isEngineUp).mockResolvedValueOnce(false);
  await deleteDataset(ana, id);
  expect(engine).not.toHaveBeenCalled();
  expect(await prisma.dataset.findUnique({ where: { id } })).toMatchObject({
    status: "deleting",
  });

  // The list, once the engine is awake.
  expect(await inList(id)).toBeUndefined();
  expect(engine).toHaveBeenCalledTimes(1);
});
