import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";

import type { CleanOptions } from "@/lib/cleaning";
import {
  allowDownload,
  loadCleaning,
  loadPreview,
  startCleaning,
} from "@/server/cleaning";
import { prisma } from "@/server/data/client";
import {
  createCleanRun,
  listCleanRuns,
  markCleanRunFailed,
  saveCleanRun,
} from "@/server/data/clean-runs";
import {
  createDataset,
  markAnalyzing,
  markUploaded,
  saveReport,
} from "@/server/data/datasets";
import { changesSchema } from "@/server/engine/cleaning";
import { isEngineUp } from "@/server/engine/health";
import { reportSchema } from "@/server/engine/report";

import states from "../../../contracts/clean-run.json";
import preview from "../../../contracts/preview.json";
import report from "../../../contracts/report.json";

// The engine is awake, except where a test says otherwise.
vi.mock("@/server/engine/health", () => ({
  isEngineUp: vi.fn(async () => true),
}));

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const options: CleanOptions = {
  spaces: true,
  duplicates: false,
  markers: ["N/A"],
  columns: { 1: { dates: "keep" } },
};
const { changes } = states.done;

beforeAll(() =>
  prisma.user.createMany({
    data: [ana, ben].map((id) => ({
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
  const users = [ana, ben];
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

/** Replaces the engine with one fixed answer. */
function engineAnswers(body: unknown, status = 200) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockClear()
    .mockImplementation(async () => Response.json(body, { status }));
}

function engineIsSilent() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no answer"));
}

async function readyFile() {
  const file = { originalName: "orders.csv", sizeBytes: 10 };
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);
  await saveReport(ana, id, reportSchema.parse(report));
  return id;
}

async function startedRun(id: string) {
  engineAnswers({}, 202);
  const runId = await startCleaning(ana, id, options);
  return runId!;
}

async function finishedRun(id: string) {
  const runId = await startedRun(id);
  engineAnswers(states.done);
  await loadCleaning(ana, id);
  return runId;
}

/** Longer ago than any request to start a run takes. */
function startedLongAgo(runId: string) {
  const createdAt = new Date(Date.now() - 60_000);
  return prisma.cleanRun.update({ where: { id: runId }, data: { createdAt } });
}

test("follows a run until its result is saved", async () => {
  const id = await readyFile();
  expect(await loadCleaning(ana, id)).toMatchObject({
    engineAnswers: true,
    newestRun: null,
    finishedRun: null,
  });

  const runId = await startedRun(id);
  engineAnswers(states.running);
  expect(await loadCleaning(ana, id)).toMatchObject({
    newestRun: { id: runId, status: "running", options, changes: null },
    finishedRun: null,
  });

  engineAnswers(states.done);
  const done = { id: runId, status: "done", options, changes };
  expect(await loadCleaning(ana, id)).toMatchObject({
    newestRun: done,
    finishedRun: done,
  });

  // Once saved, the engine is not asked again.
  const engine = engineAnswers({}, 500);
  expect(await loadCleaning(ana, id)).toMatchObject({ finishedRun: done });
  expect(engine).not.toHaveBeenCalled();
});

test("another user can neither start, see, preview nor download", async () => {
  const id = await readyFile();
  const runId = await finishedRun(id);
  const going = await startedRun(id);

  const engine = engineAnswers(preview);
  expect(await startCleaning(ben, id, options)).toBeNull();
  expect(await loadCleaning(ben, id)).toBeNull();
  expect(await loadPreview(ben, id, runId)).toBeNull();
  expect(await allowDownload(ben, id, runId)).toBeNull();
  expect(engine).not.toHaveBeenCalled();

  expect(await createCleanRun(ben, id, options)).toBeNull();
  expect(await listCleanRuns(ben, id)).toEqual([]);
  await markCleanRunFailed(ben, id, going, { code: "INTERNAL" });
  await saveCleanRun(ben, id, going, changesSchema.parse(changes));
  const runs = await listCleanRuns(ana, id);
  expect(runs.map((run) => [run.id, run.status])).toEqual([
    [going, "running"],
    [runId, "done"],
  ]);
});

test("a run belongs to one file, also for its owner", async () => {
  const [id, other] = [await readyFile(), await readyFile()];
  const runId = await finishedRun(id);
  const engine = engineAnswers(preview);
  expect(await loadPreview(ana, other, runId)).toBeNull();
  expect(await allowDownload(ana, other, runId)).toBeNull();
  expect(engine).not.toHaveBeenCalled();
});

test("only a finished run can be previewed and downloaded", async () => {
  const id = await readyFile();
  const runId = await startedRun(id);
  const engine = engineAnswers(preview);
  expect(await loadPreview(ana, id, runId)).toBeNull();
  expect(await allowDownload(ana, id, runId)).toBeNull();
  expect(engine).not.toHaveBeenCalled();

  engineAnswers(states.done);
  await loadCleaning(ana, id);
  engineAnswers(preview);
  expect(await loadPreview(ana, id, runId)).toEqual(preview);
  expect((await allowDownload(ana, id, runId))?.url).toMatch(
    `/datasets/${id}/runs/${runId}/file`,
  );

  // Replaced in another tab a moment ago.
  engineAnswers({ error: { code: "FILE_NOT_FOUND", message: "" } }, 404);
  expect(await loadPreview(ana, id, runId)).toBeNull();
  engineAnswers({ error: { code: "INTERNAL", message: "" } }, 500);
  await expect(loadPreview(ana, id, runId)).rejects.toThrow("500");
});

test("a file without a report cannot be cleaned", async () => {
  const file = { originalName: "orders.csv", sizeBytes: 10 };
  const { id } = await createDataset(ana, file);
  const engine = engineAnswers({}, 202);
  expect(await startCleaning(ana, id, options)).toBeNull();
  expect(await createCleanRun(ana, id, options)).toBeNull();
  expect(await loadCleaning(ana, id)).toBeNull();
  expect(engine).not.toHaveBeenCalled();
});

test("refuses columns and markers that are not in the report", async () => {
  const id = await readyFile();
  const engine = engineAnswers({}, 202);
  for (const wrong of [
    { columns: { [report.columnCount]: { names: true } } },
    // The report lists it only when it looked for it.
    { markers: ["ERROR"] },
    // Its name for blank cells, which always count.
    { markers: ["empty"] },
  ]) {
    const runId = await startCleaning(ana, id, { ...options, ...wrong });
    expect(runId).toBeNull();
  }
  expect(engine).not.toHaveBeenCalled();
});

test("keeps the last finished run until a newer one is finished", async () => {
  const id = await readyFile();
  const first = await finishedRun(id);

  const second = await startedRun(id);
  engineAnswers(states.failed);
  expect(await loadCleaning(ana, id)).toMatchObject({
    newestRun: {
      id: second,
      status: "failed",
      errorCode: "MIXED_CURRENCIES",
      errorDetails: { column: 3 },
    },
    finishedRun: { id: first },
  });

  const third = await finishedRun(id);
  const ids = (await listCleanRuns(ana, id)).map((run) => run.id);
  expect(ids).toEqual([third]);
});

test("a new run first notes that the one before has finished", async () => {
  const id = await readyFile();
  await finishedRun(id);
  const second = await startedRun(id);

  // Nobody looked, but the engine has replaced the first file by now.
  engineAnswers(states.done);
  const third = await startCleaning(ana, id, options);
  const ids = (await listCleanRuns(ana, id)).map((run) => run.id);
  expect(ids).toEqual([third, second]);
});

test("a late result does not bring back a replaced run", async () => {
  const id = await readyFile();
  const old = await startedRun(id);
  const next = await createCleanRun(ana, id, options);

  await saveCleanRun(ana, id, old, changesSchema.parse(changes));
  await markCleanRunFailed(ana, id, old, { code: "INTERNAL" });
  const runs = await listCleanRuns(ana, id);
  expect(runs.map((run) => [run.id, run.status])).toEqual([[next, "running"]]);
});

test("starting at the same time in several tabs leaves one run", async () => {
  const id = await readyFile();
  engineAnswers({}, 202);
  await Promise.all([1, 2, 3].map(() => startCleaning(ana, id, options)));
  expect(await listCleanRuns(ana, id)).toHaveLength(1);
});

test("a run that the engine refuses has failed, with the reason", async () => {
  const id = await readyFile();
  vi.spyOn(console, "error").mockImplementation(() => {});
  engineAnswers({ error: { code: "INVALID_OPTIONS", message: "" } }, 422);
  await startCleaning(ana, id, options);
  expect(await listCleanRuns(ana, id)).toMatchObject([
    { status: "failed", errorCode: "INVALID_OPTIONS" },
  ]);
});

test("keeps waiting for an engine that does not answer", async () => {
  const id = await readyFile();
  engineIsSilent();
  const runId = await startCleaning(ana, id, options);
  await startedLongAgo(runId!);
  expect(await loadCleaning(ana, id)).toMatchObject({
    engineAnswers: false,
    newestRun: { status: "running" },
  });

  // It had started after all.
  engineAnswers(states.done);
  expect(await loadCleaning(ana, id)).toMatchObject({
    finishedRun: { id: runId },
  });
});

test("a run that the engine does not know is lost, but not at once", async () => {
  const id = await readyFile();
  const runId = await startedRun(id);
  engineAnswers(states.none);
  // The request to start it may still be on its way.
  expect(await loadCleaning(ana, id)).toMatchObject({
    newestRun: { status: "running" },
  });

  await startedLongAgo(runId);
  expect(await loadCleaning(ana, id)).toMatchObject({
    newestRun: { status: "failed", errorCode: "INTERRUPTED" },
  });
});

test("asks a sleeping engine nothing, and waits for it", async () => {
  const id = await readyFile();
  const first = await finishedRun(id);
  await startedRun(id);

  const engine = engineAnswers(states.done);
  vi.mocked(isEngineUp).mockResolvedValueOnce(false);
  expect(await loadCleaning(ana, id)).toMatchObject({
    engineAnswers: false,
    newestRun: { status: "running" },
    finishedRun: { id: first },
  });
  vi.mocked(isEngineUp).mockResolvedValueOnce(false);
  expect(await loadPreview(ana, id, first)).toBe("asleep");
  // Someone else does not even learn that.
  expect(await loadPreview(ben, id, first)).toBeNull();
  expect(engine).not.toHaveBeenCalled();
});
