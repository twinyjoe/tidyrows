import { randomInt, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";

import type { LoginProvider } from "@/lib/account";
import { createAuth } from "@/server/auth";
import { prisma } from "@/server/data/client";
import { env } from "@/server/env";

// Made-up keys. The real Google and GitHub are never called here.
const auth = createAuth({
  ...env,
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret",
});

type Person = { id: number; email: string; verified: boolean };

let email: string;
let id: number;
beforeEach(() => {
  // Random, so that a record left by a stopped run cannot match.
  id = randomInt(1_000_000_000);
  email = `test-${randomUUID()}@example.com`;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await prisma.user.deleteMany({ where: { email } });
});
afterAll(() => prisma.$disconnect());

/** Answers like Google and GitHub after this person has logged in there. */
function pretendToBe({ id, email, verified }: Person) {
  const claims = {
    sub: String(id),
    name: "A",
    email,
    email_verified: verified,
  };
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const answers: Record<string, object> = {
    "https://github.com/login/oauth/access_token": {
      access_token: "github-token",
      token_type: "bearer",
    },
    "https://api.github.com/user": { id, login: "a", name: "A", email: null },
    "https://api.github.com/user/emails": [{ email, verified, primary: true }],
    "https://oauth2.googleapis.com/token": {
      access_token: "google-token",
      refresh_token: "google-refresh",
      id_token: `${part({ alg: "RS256" })}.${part(claims)}.unchecked`,
    },
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    const answer = answers[url];
    if (!answer) throw new Error(`Unexpected request to ${url}`);
    return Response.json(answer);
  });
}

function cookieFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function post(path: string, body: object, server = auth) {
  return server.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.BETTER_AUTH_URL,
      },
      body: JSON.stringify(body),
    }),
  );
}

/** Clicks the button, then comes back from the provider. */
async function logIn(provider: LoginProvider, { sameBrowser = true } = {}) {
  const start = await post("/sign-in/social", {
    provider,
    callbackURL: "/reports",
  });
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  const back = await auth.handler(
    new Request(
      `${env.BETTER_AUTH_URL}/api/auth/callback/${provider}?code=made-up&state=${state}`,
      { headers: { cookie: sameBrowser ? cookieFrom(start) : "" } },
    ),
  );
  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cookieFrom(back) }),
  });
  return { to: back.headers.get("location"), userId: session?.user.id };
}

const accounts = () =>
  prisma.account.findMany({
    where: { user: { email } },
    orderBy: { createdAt: "asc" },
  });

const failedWith = (code: string) => ({
  to: `${env.BETTER_AUTH_URL}/login?error=${code}`,
  userId: undefined,
});

test.each(["google", "github"] as const)(
  "the first login with %s creates an account, and the next one opens it",
  async (provider) => {
    pretendToBe({ id, email, verified: true });

    const first = await logIn(provider);
    expect(first).toEqual({ to: "/reports", userId: expect.any(String) });
    expect(await logIn(provider)).toEqual(first);

    const [account, ...others] = await accounts();
    expect(others).toEqual([]);
    expect(account).toMatchObject({
      providerId: provider,
      accountId: String(id),
      // Not needed after the login, so never kept.
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
  },
);

test("is never joined to a password account, whose email nobody confirmed", async () => {
  await post("/sign-up/email", {
    email,
    password: "a-long-password",
    name: "A",
  });
  pretendToBe({ id, email, verified: true });

  expect(await logIn("google")).toEqual(failedWith("account_not_linked"));
  expect(await logIn("github")).toEqual(failedWith("account_not_linked"));
  expect(await accounts()).toMatchObject([{ providerId: "credential" }]);
});

test("Google and GitHub open the same account when both confirmed the email", async () => {
  pretendToBe({ id, email, verified: true });

  const google = await logIn("google");
  expect(google.userId).toBeTruthy();
  expect(await logIn("github")).toEqual(google);
});

test("an address that GitHub did not confirm opens nobody's account", async () => {
  pretendToBe({ id, email, verified: true });
  await logIn("google");

  pretendToBe({ id: id + 1, email, verified: false });
  expect(await logIn("github")).toEqual(failedWith("account_not_linked"));
  expect(await accounts()).toHaveLength(1);
});

test("a login that another browser started is refused", async () => {
  pretendToBe({ id, email, verified: true });

  expect(await logIn("github", { sameBrowser: false })).toEqual(
    failedWith("state_mismatch"),
  );
  expect(await accounts()).toEqual([]);
});

test("without the email login, only Google and GitHub create an account", async () => {
  const live = createAuth({
    ...env,
    EMAIL_LOGIN: "off",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
  });
  const person = { email, password: "a-long-password", name: "A" };

  // Also for someone who made a password account before it was turned off.
  for (const makeAccountFirst of [false, true]) {
    if (makeAccountFirst) await post("/sign-up/email", person);
    const before = await accounts();
    for (const path of ["/sign-up/email", "/sign-in/email"]) {
      const response = await post(path, person, live);
      expect(response.status).toBe(400);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect(await accounts()).toEqual(before);
  }

  const start = await post("/sign-in/social", { provider: "github" }, live);
  expect(start.status).toBe(200);
});
