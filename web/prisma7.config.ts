import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma does not read .env by itself. Real environment variables win over it.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Empty is fine for `prisma generate`, which needs no database.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
