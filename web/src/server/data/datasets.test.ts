import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";

import { MAX_STORED_BYTES } from "@/lib/upload";
import { prisma } from "@/server/data/client";
import {
  createDataset,
  getDataset,
  getReport,
  listDatasets,
  markAnalyzing,
  markDeleting,
  markFailed,
  markUnfinishedDeleting,
  markUploaded,
  NoRoomError,
  removeDataset,
  saveReport,
} from "@/server/data/datasets";
import { reportSchema } from "@/server/engine/report";

import contract from "../../../../contracts/report.json";

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const report = reportSchema.parse(contract);
const file = { originalName: "orders.csv", sizeBytes: 1234 };

const users = [ana, ben];

function addUsers(ids: string[]) {
  return prisma.user.createMany({
    data: ids.map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  });
}

beforeAll(() => addUsers(users));

afterAll(async () => {
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test("a new record belongs to its user and waits for the file", async () => {
  const { id } = await createDataset(ana, file);

  expect(await getDataset(ana, id)).toMatchObject({
    ...file,
    userId: ana,
    status: "awaiting_upload",
    errorCode: null,
  });
});

test("a caller cannot choose the owner or the status", async () => {
  const sneaky = { ...file, userId: ben, status: "ready", id: "chosen" };
  const dataset = await createDataset(ana, sneaky);

  expect(dataset).toMatchObject({ userId: ana, status: "awaiting_upload" });
  expect(dataset.id).not.toBe("chosen");
});

test("another user's record looks like a missing one", async () => {
  const { id } = await createDataset(ana, file);

  expect(await getDataset(ben, id)).toBeNull();
  expect(await getDataset(ben, randomUUID())).toBeNull();
});

test("only the owner can mark a file as uploaded", async () => {
  const { id } = await createDataset(ana, file);

  expect(await markUploaded(ben, id)).toBe(false);
  expect((await getDataset(ana, id))?.status).toBe("awaiting_upload");

  expect(await markUploaded(ana, id)).toBe(true);
  expect((await getDataset(ana, id))?.status).toBe("uploaded");
});

test("a later status is never set back to uploaded", async () => {
  const { id } = await createDataset(ana, file);
  await prisma.dataset.update({ where: { id }, data: { status: "ready" } });

  expect(await markUploaded(ana, id)).toBe(false);
  expect((await getDataset(ana, id))?.status).toBe("ready");
});

test("another user cannot start, fail, save or read an analysis", async () => {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  const status = async () => (await getDataset(ana, id))?.status;

  await markAnalyzing(ben, id);
  expect(await status()).toBe("uploaded");

  await markAnalyzing(ana, id);
  await markFailed(ben, id, { code: "INTERNAL" });
  await saveReport(ben, id, report);
  expect(await status()).toBe("analyzing");
  expect(await getReport(ana, id)).toBeNull();

  await saveReport(ana, id, report);
  expect(await status()).toBe("ready");
  expect(await getReport(ana, id)).toEqual(report);
  expect(await getReport(ben, id)).toBeNull();
});

test("a list holds only the user's own files, newest first", async () => {
  const cleo = `test-cleo-${randomUUID()}`;
  const dan = `test-dan-${randomUUID()}`;
  users.push(cleo, dan);
  await addUsers([cleo, dan]);

  const add = async (userId: string, originalName: string, day: number) => {
    const { id } = await createDataset(userId, { ...file, originalName });
    const createdAt = new Date(Date.UTC(2026, 0, day));
    await prisma.dataset.update({ where: { id }, data: { createdAt } });
    return id;
  };
  const older = await add(cleo, "older.csv", 1);
  const newer = await add(cleo, "newer.csv", 2);
  const unfinished = await add(cleo, "unfinished.csv", 3);
  const other = await add(dan, "other.csv", 4);
  for (const id of [older, newer]) await markUploaded(cleo, id);
  await markUploaded(dan, other);
  await markAnalyzing(cleo, older);
  await saveReport(cleo, older, report);

  const list = await listDatasets(cleo);
  expect(list.map(({ id }) => id)).toEqual([newer, older]);
  expect(list.map(({ id }) => id)).not.toContain(unfinished);
  expect(list[0]?.report).toBeNull();
  // Only what the list shows, never the values inside the report.
  expect(list[1]?.report).toEqual({ score: 85, rowCount: 8 });

  expect((await listDatasets(dan)).map(({ id }) => id)).toEqual([other]);
  expect(await listDatasets(randomUUID())).toEqual([]);
});

test("saving a report twice at the same time keeps one", async () => {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);

  await Promise.all([
    saveReport(ana, id, report),
    saveReport(ana, id, report),
    saveReport(ana, id, report),
  ]);
  expect(await prisma.report.count({ where: { datasetId: id } })).toBe(1);

  // A late failure cannot undo it.
  await markFailed(ana, id, { code: "INTERNAL" });
  expect((await getDataset(ana, id))?.status).toBe("ready");
});

test("a failed analysis can start again", async () => {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);
  const error = { code: "BAD_QUOTES", details: { row: 12 } };
  await markFailed(ana, id, error);
  expect(await getDataset(ana, id)).toMatchObject({
    errorCode: "BAD_QUOTES",
    errorDetails: { row: 12 },
  });

  await markAnalyzing(ana, id);
  expect(await getDataset(ana, id)).toMatchObject({
    status: "analyzing",
    errorCode: null,
    errorDetails: null,
  });
});

test("only the owner can delete a file and its report", async () => {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);
  await saveReport(ana, id, report);

  expect(await markDeleting(ben, id)).toBe(false);
  await removeDataset(ben, id);
  // Without the mark, the stored files could still be there.
  await removeDataset(ana, id);
  expect(await getReport(ana, id)).toEqual(report);

  expect(await markDeleting(ana, id)).toBe(true);
  await removeDataset(ben, id);
  expect(await prisma.dataset.count({ where: { id } })).toBe(1);

  await removeDataset(ana, id);
  expect(await prisma.dataset.count({ where: { id } })).toBe(0);
  expect(await prisma.report.count({ where: { datasetId: id } })).toBe(0);
});

test("a file marked for deletion looks missing and stays marked", async () => {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);
  await saveReport(ana, id, report);
  await markDeleting(ana, id);

  expect(await getDataset(ana, id)).toBeNull();
  expect(await getReport(ana, id)).toBeNull();

  expect(await markUploaded(ana, id)).toBe(false);
  await markAnalyzing(ana, id);
  await saveReport(ana, id, report);
  await markFailed(ana, id, { code: "INTERNAL" });
  const list = await listDatasets(ana);
  expect(list.find((item) => item.id === id)?.status).toBe("deleting");
});

test("only the owner's unfinished uploads can be marked as such", async () => {
  const [waiting, arrived] = [
    await createDataset(ana, file),
    await createDataset(ana, file),
  ];
  await markUploaded(ana, arrived.id);
  const inAnHour = new Date(Date.now() + 3_600_000);
  const anHourAgo = new Date(Date.now() - 3_600_000);
  const status = async (id: string) =>
    (await prisma.dataset.findUniqueOrThrow({ where: { id } })).status;

  expect(await markUnfinishedDeleting(ben, { id: waiting.id })).toBe(0);
  await markUnfinishedDeleting(ben, { startedBefore: inAnHour });
  await markUnfinishedDeleting(ana, { startedBefore: anHourAgo });
  expect(await status(waiting.id)).toBe("awaiting_upload");

  expect(await markUnfinishedDeleting(ana, { id: arrived.id })).toBe(0);
  await markUnfinishedDeleting(ana, { startedBefore: inAnHour });
  expect(await status(waiting.id)).toBe("deleting");
  expect(await status(arrived.id)).toBe("uploaded");
});

test("a user with files cannot be deleted, which would lose track of them", async () => {
  await createDataset(ana, file);
  await expect(prisma.user.delete({ where: { id: ana } })).rejects.toThrow();
});

test("uploads that start together cannot take the same room", async () => {
  const cleo = `test-cleo-${randomUUID()}`;
  users.push(cleo);
  await addUsers([cleo]);

  const third = { ...file, sizeBytes: Math.floor(MAX_STORED_BYTES / 3) };
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => createDataset(cleo, third)),
  );
  const refused = results.filter((result) => result.status === "rejected");
  expect(refused).toHaveLength(2);
  for (const { reason } of refused) expect(reason).toBeInstanceOf(NoRoomError);

  // Exactly what is left still fits.
  const freeBytes = MAX_STORED_BYTES - 3 * third.sizeBytes;
  await createDataset(cleo, { ...file, sizeBytes: freeBytes });
  await expect(createDataset(cleo, { ...file, sizeBytes: 1 })).rejects.toThrow(
    NoRoomError,
  );
});
