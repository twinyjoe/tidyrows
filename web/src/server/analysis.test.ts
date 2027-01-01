import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";

import { loadReport, loadReportList, startAnalysis } from "@/server/analysis";
import { prisma } from "@/server/data/client";
import {
  createDataset,
  getDataset,
  markUploaded,
} from "@/server/data/datasets";
import { isEngineUp } from "@/server/engine/health";

import states from "../../../contracts/analysis.json";
import report from "../../../contracts/report.json";

// The engine is awake, except where a test says otherwise.
vi.mock("@/server/engine/health", () => ({
  isEngineUp: vi.fn(async () => true),
}));

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;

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

async function uploadedFile() {
  const file = { originalName: "orders.csv", sizeBytes: 10 };
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  return id;
}

async function runningAnalysis() {
  const id = await uploadedFile();
  engineAnswers({}, 202);
  await startAnalysis(ana, id);
  return id;
}

test("follows an analysis until its report is saved", async () => {
  const id = await runningAnalysis();

  engineAnswers(states.running);
  expect(await loadReport(ana, id)).toMatchObject({
    dataset: { status: "analyzing" },
    engineAnswers: true,
    report: null,
  });

  engineAnswers({ status: "done", report });
  expect((await loadReport(ana, id))?.report).toEqual(report);

  // Once saved, the engine is not asked again.
  const engine = engineAnswers({}, 500);
  expect((await loadReport(ana, id))?.report).toEqual(report);
  expect(engine).not.toHaveBeenCalled();
});

test("notes a failure, and a job that the engine lost", async () => {
  const failed = await runningAnalysis();
  engineAnswers(states.failed);
  expect(await loadReport(ana, failed)).toMatchObject({
    dataset: {
      status: "failed",
      errorCode: "ROW_LENGTH_MISMATCH",
      errorDetails: { row: 3, found: 1, expected: 2 },
    },
  });

  const lost = await runningAnalysis();
  engineAnswers(states.none);
  expect(await loadReport(ana, lost)).toMatchObject({
    dataset: { status: "failed", errorCode: "INTERRUPTED" },
  });
});

test("keeps waiting while the engine does not answer", async () => {
  const id = await runningAnalysis();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no answer"));
  vi.spyOn(console, "error").mockImplementation(() => {});

  expect(await loadReport(ana, id)).toMatchObject({
    dataset: { status: "analyzing" },
    engineAnswers: false,
  });
});

test("an analysis that could not start can be started later", async () => {
  const id = await uploadedFile();
  engineAnswers({}, 500);
  await expect(startAnalysis(ana, id)).rejects.toThrow("500");
  expect((await getDataset(ana, id))?.status).toBe("uploaded");
});

test("the list settles analyses that have ended since", async () => {
  const id = await runningAnalysis();
  const inList = async (userId: string) =>
    (await loadReportList(userId)).find((dataset) => dataset.id === id);

  // Someone else's list neither shows the file nor asks about it.
  const engine = engineAnswers({ status: "done", report });
  expect(await inList(ben)).toBeUndefined();
  expect(engine).not.toHaveBeenCalled();

  engineAnswers(states.running);
  expect(await inList(ana)).toMatchObject({ status: "analyzing" });

  engineAnswers({ status: "done", report });
  expect(await inList(ana)).toMatchObject({
    status: "ready",
    report: { score: 85, rowCount: 8 },
  });
});

test("the list still opens while the engine does not answer", async () => {
  const id = await runningAnalysis();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no answer"));
  vi.spyOn(console, "error").mockImplementation(() => {});

  const list = await loadReportList(ana);
  expect(list.find((dataset) => dataset.id === id)?.status).toBe("analyzing");
});

test("another user reaches neither the report nor the engine", async () => {
  const id = await uploadedFile();
  const engine = engineAnswers({ status: "done", report });

  await startAnalysis(ben, id);
  expect(await loadReport(ben, id)).toBeNull();
  expect(engine).not.toHaveBeenCalled();
});

test("asks a sleeping engine nothing, and waits for it", async () => {
  const id = await runningAnalysis();
  const engine = engineAnswers({ status: "done", report });
  vi.mocked(isEngineUp).mockResolvedValueOnce(false);
  expect(await loadReport(ana, id)).toMatchObject({
    dataset: { status: "analyzing" },
    engineAnswers: false,
  });
  vi.mocked(isEngineUp).mockResolvedValueOnce(false);
  const list = await loadReportList(ana);
  expect(list.find((item) => item.id === id)?.status).toBe("analyzing");
  expect(engine).not.toHaveBeenCalled();

  // Awake again, so the next load finds the result.
  expect((await loadReport(ana, id))?.report).toEqual(report);
});
