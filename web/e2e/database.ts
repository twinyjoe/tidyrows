import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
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

/** Removes a test account and its files, so nothing stays on this computer. */
export async function deleteUser(email: string) {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  const owned = { where: { user: { email } } };
  const datasets = await prisma.dataset.findMany(owned);
  for (const { id } of datasets) {
    await rm(join(storedFiles, id), { recursive: true, force: true });
  }
  await prisma.dataset.deleteMany(owned);
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
}
