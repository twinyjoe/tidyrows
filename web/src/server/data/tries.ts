import { prisma } from "@/server/data/client";

// Better Auth counts login tries in the same table. None of its rules looks
// further back than a minute, so older rows are of no use to it either.
const WINDOW_MS = 60_000;

/**
 * Counts one more try under this key. Gives how many there were within a
 * minute of the first one, including this one.
 */
export async function countTry(key: string) {
  const now = Date.now();
  // The keys hold visitors' addresses, which should not stay for long.
  await prisma.rateLimit.deleteMany({
    where: { lastRequest: { lte: now - WINDOW_MS } },
  });
  // One statement in the database, so tries at the same moment all count.
  const { count } = await prisma.rateLimit.upsert({
    where: { key },
    create: { key, count: 1, lastRequest: now },
    // The time stays, so the wait ends even for someone who keeps trying.
    update: { count: { increment: 1 } },
  });
  return count;
}
