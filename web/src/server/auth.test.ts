import { afterAll, expect, test } from "vitest";

import { auth } from "@/server/auth";
import { prisma } from "@/server/data/client";
import { env } from "@/server/env";

afterAll(() => prisma.$disconnect());

test("the auth routes answer", async () => {
  const response = await auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth/ok`),
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

test("the four auth tables exist", async () => {
  const counts = await Promise.all([
    prisma.user.count(),
    prisma.session.count(),
    prisma.account.count(),
    prisma.verification.count(),
  ]);

  expect(counts).toHaveLength(4);
});

test("sign-up is turned off", async () => {
  const email = "nobody@example.com";
  const response = await auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.BETTER_AUTH_URL,
      },
      body: JSON.stringify({ email, password: "a-long-password", name: "No" }),
    }),
  );

  expect(response.status).toBe(400);
  expect(await prisma.user.count({ where: { email } })).toBe(0);
});
