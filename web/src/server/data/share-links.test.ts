import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";

import { prisma } from "@/server/data/client";
import {
  createDataset,
  markAnalyzing,
  markDeleting,
  markUploaded,
  removeDataset,
  saveReport,
} from "@/server/data/datasets";
import {
  createShareLink,
  getSharedReport,
  getShareToken,
  revokeShareLink,
} from "@/server/data/share-links";
import { toSharedReport } from "@/lib/shared-report";
import { reportSchema } from "@/server/engine/report";

import contract from "../../../../contracts/report.json";

const ana = `test-ana-${randomUUID()}`;
const ben = `test-ben-${randomUUID()}`;
const users = [ana, ben];

beforeAll(() =>
  prisma.user.createMany({
    data: users.map((id) => ({
      id,
      name: "Test",
      email: `${id}@example.com`,
    })),
  }),
);

afterAll(async () => {
  await prisma.dataset.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

const file = { originalName: "orders.csv", sizeBytes: 1234 };

/** A file of Ana with a finished report. */
async function addReport() {
  const { id } = await createDataset(ana, file);
  await markUploaded(ana, id);
  await markAnalyzing(ana, id);
  await saveReport(ana, id, reportSchema.parse(contract));
  return id;
}

function countLinks(datasetId: string) {
  return prisma.shareLink.count({ where: { report: { datasetId } } });
}

test("a report is private until its owner shares it", async () => {
  const id = await addReport();
  expect(await getShareToken(ana, id)).toBeNull();

  expect(await createShareLink(ana, id)).toBe(true);
  // 32 random bytes, in letters that are safe in a web address.
  expect(await getShareToken(ana, id)).toMatch(/^[\w-]{43}$/);
});

test("another user can neither see, create nor turn off a link", async () => {
  const id = await addReport();
  expect(await createShareLink(ben, id)).toBe(false);
  expect(await countLinks(id)).toBe(0);

  await createShareLink(ana, id);
  const token = await getShareToken(ana, id);
  expect(await getShareToken(ben, id)).toBeNull();
  await revokeShareLink(ben, id);
  expect(await getShareToken(ana, id)).toBe(token);
});

test("a report has one working link, even when two tabs ask at once", async () => {
  const id = await addReport();
  await Promise.all([1, 2, 3].map(() => createShareLink(ana, id)));
  expect(await countLinks(id)).toBe(1);

  const token = await getShareToken(ana, id);
  await createShareLink(ana, id);
  expect(await getShareToken(ana, id)).toBe(token);
});

test("a link that was turned off never comes back", async () => {
  const id = await addReport();
  const other = await addReport();
  await createShareLink(ana, id);
  await createShareLink(ana, other);
  const token = (await getShareToken(ana, id))!;

  await revokeShareLink(ana, id);
  expect(await getShareToken(ana, id)).toBeNull();
  const { revokedAt } = await prisma.shareLink.findUniqueOrThrow({
    where: { token },
  });
  expect(revokedAt).not.toBeNull();
  // Only this report's link is off.
  expect(await getShareToken(ana, other)).not.toBeNull();

  await createShareLink(ana, id);
  expect(await getShareToken(ana, id)).not.toBe(token);

  // Turning the new one off keeps the time at which the first one ended.
  await revokeShareLink(ana, id);
  const first = await prisma.shareLink.findUnique({ where: { token } });
  expect(first?.revokedAt).toEqual(revokedAt);
});

test("a link opens only the shared part of its own report", async () => {
  const id = await addReport();
  await createShareLink(ana, id);
  const token = (await getShareToken(ana, id))!;

  const shared = await getSharedReport(token);
  expect(shared).toEqual(toSharedReport(reportSchema.parse(contract)));
  const text = JSON.stringify(shared);
  for (const hidden of [id, ana, file.originalName, "Riverside", "2026-09"]) {
    expect(text).not.toContain(hidden);
  }
});

test("a link stops working when it is turned off or its report goes", async () => {
  const id = await addReport();
  await createShareLink(ana, id);
  const first = (await getShareToken(ana, id))!;
  await revokeShareLink(ana, id);
  expect(await getSharedReport(first)).toBeNull();

  // A new link does not bring the old one back.
  await createShareLink(ana, id);
  const second = (await getShareToken(ana, id))!;
  expect(await getSharedReport(second)).not.toBeNull();
  expect(await getSharedReport(first)).toBeNull();

  await markDeleting(ana, id);
  expect(await getSharedReport(second)).toBeNull();
});

test("nothing but a real token opens a report", async () => {
  const id = await addReport();
  await createShareLink(ana, id);
  const token = (await getShareToken(ana, id))!;
  const { id: linkId, reportId } = await prisma.shareLink.findUniqueOrThrow({
    where: { token },
  });
  for (const wrong of [
    ...["", id, linkId, reportId, token.slice(1), `${token}a`],
    ...["a".repeat(43), "\0".repeat(43), "%".repeat(43)],
  ]) {
    expect(await getSharedReport(wrong)).toBeNull();
  }
});

test("a file without a report cannot be shared", async () => {
  const { id } = await createDataset(ana, file);
  expect(await createShareLink(ana, id)).toBe(false);
});

test("deleting a report ends its link", async () => {
  const id = await addReport();
  await createShareLink(ana, id);

  await markDeleting(ana, id);
  expect(await getShareToken(ana, id)).toBeNull();
  expect(await createShareLink(ana, id)).toBe(false);

  await removeDataset(ana, id);
  expect(await countLinks(id)).toBe(0);
});
