import { afterAll, expect, test } from "vitest";

import { prisma } from "@/server/data/client";

afterAll(() => prisma.$disconnect());

test("connects to PostgreSQL 16", async () => {
  const rows = await prisma.$queryRaw<{ version: number }[]>`
    SELECT current_setting('server_version_num')::int AS version
  `;

  expect(Math.floor((rows[0]?.version ?? 0) / 10000)).toBe(16);
});
