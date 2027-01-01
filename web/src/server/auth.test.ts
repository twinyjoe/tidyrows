import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, test } from "vitest";

import { auth, createAuth, visitorAddress } from "@/server/auth";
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

/** Sends a request the way the browser does. */
function post(path: string, body: object, cookie = "") {
  return auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.BETTER_AUTH_URL,
        cookie,
      },
      body: JSON.stringify(body),
    }),
  );
}

/** The session cookie a browser would send back. */
function cookieFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function sessionFor(cookie: string) {
  return auth.api.getSession({ headers: new Headers({ cookie }) });
}

describe("an account", () => {
  const email = `test-${randomUUID()}@example.com`;
  const password = "a-long-password";

  afterAll(() => prisma.user.deleteMany({ where: { email } }));

  test("can be created, left and opened again", async () => {
    const signup = await post("/sign-up/email", { email, password, name: "A" });
    expect(signup.status).toBe(200);
    const first = cookieFrom(signup);
    expect((await sessionFor(first))?.user.email).toBe(email);

    await post("/sign-out", {}, first);
    expect(await sessionFor(first)).toBeNull();

    const login = await post("/sign-in/email", { email, password });
    expect((await sessionFor(cookieFrom(login)))?.user.email).toBe(email);
  });

  test("keeps its password as a hash, and its session out of reach of scripts", async () => {
    const account = await prisma.account.findFirstOrThrow({
      where: { user: { email } },
    });
    expect(account.password).toBeTruthy();
    expect(account.password).not.toContain(password);

    const login = await post("/sign-in/email", { email, password });
    expect(login.headers.getSetCookie()[0]).toMatch(/HttpOnly.*SameSite=Lax/i);
  });

  test("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await post("/sign-in/email", {
      email,
      password: "wrong-one",
    });
    const unknown = await post("/sign-in/email", {
      email: `unknown-${email}`,
      password,
    });

    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  test("cannot be created twice or with a short password", async () => {
    const again = await post("/sign-up/email", { email, password, name: "B" });
    expect(await again.json()).toMatchObject({
      code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
    });

    const short = await post("/sign-up/email", {
      email: `short-${email}`,
      password: "1234567",
      name: "C",
    });
    expect(await short.json()).toMatchObject({ code: "PASSWORD_TOO_SHORT" });
  });
});

test("login tries count together in every process, per address", async () => {
  // Each process of the live site has its own copy.
  const processes = [createAuth(env), createAuth(env)];
  for (const { $context } of processes) {
    (await $context).rateLimit.enabled = true;
  }
  const guess = async (process: number, address: string) => {
    const response = await processes[process]!.handler(
      new Request(`${env.BETTER_AUTH_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.BETTER_AUTH_URL,
          "x-forwarded-for": address,
        },
        body: JSON.stringify({ email: "nobody@example.com", password: "no" }),
      }),
    );
    return response.status;
  };
  const network = `2001:db8:${randomUUID().slice(0, 4)}`;
  const first = `${network}:1::1`;
  const second = `${network}:2::1`;

  try {
    for (const process of [0, 1, 0]) {
      expect(await guess(process, first)).toBe(401);
    }
    expect(await guess(1, first)).toBe(429);
    expect(await guess(1, second)).toBe(401);
  } finally {
    const addresses = [first, second].map((address) =>
      visitorAddress(new Headers({ "x-forwarded-for": address })),
    );
    const { count } = await prisma.rateLimit.deleteMany({
      where: { key: { in: addresses.map((ip) => `${ip}|/sign-in/email`) } },
    });
    expect(count).toBe(2);
  }
});
