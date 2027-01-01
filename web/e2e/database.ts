import { existsSync } from "node:fs";
import { chmod, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";

// Playwright does not read .env by itself.
if (existsSync(".env")) process.loadEnvFile(".env");

// Below the folder that playwright.config.ts gives the engine, so a test never
// touches the files of your own server.
const storedFiles = "../engine/data/e2e/datasets";

/** Says whether anything is still stored for a file. */
export function hasStoredFiles(datasetId: string) {
  return existsSync(join(storedFiles, datasetId));
}

/** The uploaded file as the engine keeps it. */
export function readOriginal(datasetId: string) {
  return readFile(join(storedFiles, datasetId, "original.csv"));
}

/** Makes deleting a file fail until the given function is called. */
export async function lockStoredFiles(datasetId: string) {
  const folder = join(storedFiles, datasetId);
  await chmod(folder, 0o500);
  return () => chmod(folder, 0o700);
}

function connect() {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
}

/** Says whether the database still knows a file. */
export async function hasRecord(datasetId: string) {
  const prisma = connect();
  const count = await prisma.dataset.count({ where: { id: datasetId } });
  await prisma.$disconnect();
  return count > 0;
}

/** Counts how often a file was cleaned, as far as the database knows. */
export async function countCleanRuns(datasetId: string) {
  const prisma = connect();
  const count = await prisma.cleanRun.count({ where: { datasetId } });
  await prisma.$disconnect();
  return count;
}

/** The links to a report, oldest first, with whether each one still works. */
export async function listShareLinks(datasetId: string) {
  const prisma = connect();
  const links = await prisma.shareLink.findMany({
    where: { report: { datasetId } },
    orderBy: { createdAt: "asc" },
  });
  await prisma.$disconnect();
  return links.map(({ token, revokedAt }) => ({ token, works: !revokedAt }));
}

/** Makes an upload look as if it started some hours earlier. */
export async function makeOlder(datasetId: string, hours: number) {
  const prisma = connect();
  await prisma.dataset.update({
    where: { id: datasetId },
    data: { createdAt: new Date(Date.now() - hours * 3_600_000) },
  });
  await prisma.$disconnect();
}

/** Notes that the daily cleanup deleted a file, and deletes it. */
export async function expireFile(datasetId: string) {
  await rm(join(storedFiles, datasetId), { recursive: true });
  const prisma = connect();
  await prisma.dataset.update({
    where: { id: datasetId },
    data: { fileState: "deleted" },
  });
  await prisma.$disconnect();
}

/** Makes a file count as larger, without storing that much. */
export async function makeLarger(datasetId: string, sizeBytes: number) {
  const prisma = connect();
  await prisma.dataset.update({
    where: { id: datasetId },
    data: { sizeBytes },
  });
  await prisma.$disconnect();
}

/** Removes a test account and its files, so nothing stays on this computer. */
export async function deleteUser(email: string) {
  const prisma = connect();
  const owned = { where: { user: { email } } };
  const datasets = await prisma.dataset.findMany(owned);
  for (const { id } of datasets) {
    await rm(join(storedFiles, id), { recursive: true, force: true });
  }
  await prisma.dataset.deleteMany(owned);
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
}
