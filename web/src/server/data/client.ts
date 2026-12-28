import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/server/env";

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: env.DATABASE_URL,
      // The driver waits forever by default if the server never answers.
      connectionTimeoutMillis: 5000,
    }),
  });
}

// Next.js reloads this file during development. Keeping the client on
// globalThis stops every reload from opening more connections.
const store = globalThis as { prisma?: ReturnType<typeof createClient> };

export const prisma = store.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") store.prisma = prisma;
