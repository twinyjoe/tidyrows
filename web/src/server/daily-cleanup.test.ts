import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";

import { MAX_STORED_BYTES } from "@/lib/upload";
import { loadReport, loadReportList } from "@/server/analysis";
import { loadCleaning, startCleaning } from "@/server/cleaning";
import { cleanUpDaily } from "@/server/daily-cleanup";
import { createCleanRun, saveCleanRun } from "@/server/data/clean-runs";
import { prisma } from "@/server/data/client";
import {
  createDataset,
  getReport,
  markAnalyzing,
  markDeleting,
  markFailed,
  markUploaded,
  NoRoomError,
  saveReport,
} from "@/server/data/datasets";
import { createShareLink, getSharedReport } from "@/server/data/share-links";
import { changesSchema } from "@/server/engine/cleaning";
import { wakeEngine } from "@/server/engine/health";
import { reportSchema } from "@/server/engine/report";

import states from "../../../contracts/clean-run.json";
import contract from "../../../contracts/report.json";

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const users = [ana, ben];
const report = reportSchema.parse(contract);

// The cleanup looks at every account, and this database also holds real ones.
// Here it may see only the accounts of this file.
vi.mock("@/server/data/cleanup", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/data/cleanup")>();
  return {
    listLeftovers: async (before: Parameters<typeof real.listLeftovers>[0]) =>
      (await real.listLeftovers(before)).filter(({ userId }) =>
        users.includes(userId),
      ),
  };
});
vi.mock("@/server/engine/health", () => ({
  isEngineUp: async () => true,
  wakeEngine: vi.fn(),
}));

beforeAll(() =>
  prisma.user.createMany({
    data: users.map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  }),
);
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(wakeEngine).mockReset();
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

type Ending = "waiting" | "uploaded" | "analyzing" | "failed" | "ready";

async function addFile(
  userId: string,
  ending: Ending,
  daysAgo: number,
  sizeBytes = 10,
) {
  const file = { originalName: "orders.csv", sizeBytes };
  const { id } = await createDataset(userId, file);
  const createdAt = new Date(Date.now() - daysAgo * 24 * 3_600_000);
  await prisma.dataset.update({ where: { id }, data: { createdAt } });
  if (ending === "waiting") return id;
  await markUploaded(userId, id);
  if (ending === "uploaded") return id;
  await markAnalyzing(userId, id);
  if (ending === "failed") await markFailed(userId, id, { code: "INTERNAL" });
  if (ending === "ready") await saveReport(userId, id, report);
  return id;
}

/** An engine that deletes everything, unless told otherwise for one file. */
function engineRuns(other: (id: string, method: string) => Response | null) {
  vi.mocked(wakeEngine).mockResolvedValue(true);
  return vi
    .spyOn(globalThis, "fetch")
    .mockClear()
    .mockImplementation(async (url, options) => {
      const id = new URL(String(url)).pathname.split("/")[2] ?? "";
      const answer = other(id, options?.method ?? "");
      return answer ?? new Response(null, { status: 204 });
    });
}

const state = async (id: string) => {
  const dataset = await prisma.dataset.findUnique({ where: { id } });
  return dataset && `${dataset.status}, ${dataset.fileState}`;
};

test("deletes files after 30 days and keeps their reports", async () => {
  const old = await addFile(ana, "ready", 30.1);
  const other = await addFile(ben, "ready", 45);
  const recent = await addFile(ana, "ready", 29.9);
  await createShareLink(ana, old);
  const { token } = await prisma.shareLink.findFirstOrThrow({
    where: { report: { datasetId: old } },
  });
  const engine = engineRuns(() => null);

  expect(await cleanUpDaily()).toEqual({ found: 2, left: 0 });
  const asked = engine.mock.calls.map(
    ([url, options]) => `${options?.method} ${new URL(String(url)).pathname}`,
  );
  expect(asked.sort()).toEqual(
    [`DELETE /datasets/${old}`, `DELETE /datasets/${other}`].sort(),
  );
  expect(await state(old)).toBe("ready, deleted");
  expect(await state(other)).toBe("ready, deleted");
  expect(await state(recent)).toBe("ready, stored");

  expect((await loadReport(ana, old))?.report).toEqual(report);
  expect(await loadReport(ben, old)).toBeNull();
  expect(await loadReportList(ana)).toHaveLength(2);
  expect(await getSharedReport(token)).not.toBeNull();

  // A second run on the same day finds nothing and lets the engine sleep.
  vi.mocked(wakeEngine).mockClear();
  expect(await cleanUpDaily()).toEqual({ found: 0, left: 0 });
  expect(wakeEngine).not.toHaveBeenCalled();
});

test("a deleted file takes no room, and cannot be cleaned any more", async () => {
  const options = { spaces: true, duplicates: true, markers: [], columns: {} };
  const id = await addFile(ana, "ready", 31, MAX_STORED_BYTES);
  const finished = await createCleanRun(ana, id, options);
  await saveCleanRun(
    ana,
    id,
    finished!,
    changesSchema.parse(states.done.changes),
  );
  const running = await createCleanRun(ana, id, options);
  await expect(addFile(ana, "waiting", 0)).rejects.toThrow(NoRoomError);

  engineRuns(() => null);
  await cleanUpDaily();
  await addFile(ana, "waiting", 0, MAX_STORED_BYTES);

  expect(await startCleaning(ana, id, options)).toBeNull();
  // A page that was open all the time may still bring back a result.
  await saveCleanRun(
    ana,
    id,
    running!,
    changesSchema.parse(states.done.changes),
  );
  expect(await loadCleaning(ana, id)).toMatchObject({
    dataset: { fileState: "deleted" },
    newestRun: null,
    finishedRun: null,
  });
});

test("removes what never finished, for people who never return", async () => {
  const stopped = await addFile(ana, "waiting", 1.1);
  const arriving = await addFile(ana, "waiting", 0.9);
  const marked = await addFile(ben, "ready", 0);
  await markDeleting(ben, marked);
  const recent = await addFile(ben, "failed", 29);
  // Without a report, there is nothing to keep after 30 days.
  const failed = await addFile(ana, "failed", 31);
  const unchecked = await addFile(ana, "uploaded", 31);

  engineRuns(() => null);
  expect(await cleanUpDaily()).toEqual({ found: 4, left: 0 });
  for (const id of [stopped, marked, failed, unchecked]) {
    expect(await state(id)).toBeNull();
  }
  expect(await state(arriving)).toBe("awaiting_upload, stored");
  expect(await state(recent)).toBe("failed, stored");
});

test("first saves a report that nobody came back for", async () => {
  const done = await addFile(ana, "analyzing", 31);
  const lost = await addFile(ana, "analyzing", 31);
  engineRuns((id, method) => {
    if (method !== "GET") return null;
    return Response.json(
      id === done ? { status: "done", report } : { status: "none" },
    );
  });

  expect(await cleanUpDaily()).toEqual({ found: 2, left: 0 });
  expect(await state(done)).toBe("ready, deleted");
  expect(await getReport(ana, done)).toEqual(report);
  expect(await state(lost)).toBeNull();
});

test("an engine that does not wake up changes nothing", async () => {
  const old = await addFile(ana, "ready", 31);
  const stopped = await addFile(ana, "waiting", 2);
  const engine = engineRuns(() => null);
  vi.mocked(wakeEngine).mockResolvedValue(false);

  expect(await cleanUpDaily()).toEqual({ found: 2, left: 2 });
  expect(engine).not.toHaveBeenCalled();
  expect(await state(old)).toBe("ready, stored");
  expect(await state(stopped)).toBe("awaiting_upload, stored");
});

test("one failure stops nothing else, and the next run tries again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const stuck = await addFile(ana, "ready", 40, MAX_STORED_BYTES);
  const others = await Promise.all(
    Array.from({ length: 6 }, () => addFile(ben, "ready", 31)),
  );

  engineRuns((id) =>
    id === stuck ? new Response(null, { status: 500 }) : null,
  );
  expect(await cleanUpDaily()).toEqual({ found: 7, left: 1 });
  for (const id of others) expect(await state(id)).toBe("ready, deleted");
  // It may still be stored, so it takes room, but nobody can use it.
  expect(await state(stuck)).toBe("ready, deleting");
  await expect(addFile(ana, "waiting", 0)).rejects.toThrow(NoRoomError);

  engineRuns(() => null);
  expect(await cleanUpDaily()).toEqual({ found: 1, left: 0 });
  expect(await state(stuck)).toBe("ready, deleted");
});
