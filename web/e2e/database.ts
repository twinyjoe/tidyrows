import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";

// Playwright does not read .env by itself.
if (existsSync(".env")) process.loadEnvFile(".env");

/** Removes a test account, so none stay in the local database. */
export async function deleteUser(email: string) {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
}
