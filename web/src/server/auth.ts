import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";

import { prisma } from "@/server/data/client";
import { env } from "@/server/env";

// No sign-in method is turned on yet, so nobody can create an account.
// That arrives with the sign-up and login pages in milestone 2.
export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
});
