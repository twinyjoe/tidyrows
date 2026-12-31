import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { getIP } from "better-auth/api";

import { MIN_PASSWORD_LENGTH, type LoginProvider } from "@/lib/account";
import { prisma } from "@/server/data/client";
import { env, type Env } from "@/server/env";

export function createAuth(settings: Env) {
  return betterAuth({
    baseURL: settings.BETTER_AUTH_URL,
    secret: settings.BETTER_AUTH_SECRET,
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: settings.EMAIL_LOGIN === "on",
      minPasswordLength: MIN_PASSWORD_LENGTH,
    },
    socialProviders: providerKeys(settings),
    // Google and GitHub are asked only who someone is. The app never calls them
    // again, so it does not keep the tokens they send.
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      account: {
        create: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
            },
          }),
        },
      },
    },
    // The live site runs in several processes, which must count together. This
    // is off in development.
    rateLimit: { storage: "database" },
    // Vercel replaces this header, so visitors cannot make up an address.
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
    // A failed Google or GitHub login comes back here with "?error=".
    onAPIError: { errorURL: `${settings.BETTER_AUTH_URL}/login` },
  });
}

/** The keys of each provider that is set up. */
function providerKeys(settings: Env) {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
  } = settings;
  return {
    ...(GOOGLE_CLIENT_ID &&
      GOOGLE_CLIENT_SECRET && {
        google: {
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
          // Many people have several accounts, so Google always asks which one.
          prompt: "select_account" as const,
        },
      }),
    ...(GITHUB_CLIENT_ID &&
      GITHUB_CLIENT_SECRET && {
        github: {
          clientId: GITHUB_CLIENT_ID,
          clientSecret: GITHUB_CLIENT_SECRET,
        },
      }),
  };
}

export const auth = createAuth(env);

/** Says who a visitor is, for limits. All without an address count as one. */
export function visitorAddress(headers: Headers) {
  return getIP(headers, auth.options) ?? "unknown";
}

/** Whether people can use an email and password here. */
export const emailLogin = env.EMAIL_LOGIN === "on";

/** The buttons to show on the login and sign-up pages. */
export const loginProviders = Object.keys(providerKeys(env)) as LoginProvider[];
