import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";

import { prisma } from "@/server/data/client";
import {
  createDataset,
  getDataset,
  markUploaded,
} from "@/server/data/datasets";

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const file = { originalName: "orders.csv", sizeBytes: 1234 };

beforeAll(() =>
  prisma.user.createMany({
    data: [ana, ben].map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  }),
);

afterAll(async () => {
  const users = [ana, ben];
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

test("a user with files cannot be deleted, which would lose track of them", async () => {
  await createDataset(ana, file);
  await expect(prisma.user.delete({ where: { id: ana } })).rejects.toThrow();
});
