import { z } from "zod";

const webAddress = z.url({
  protocol: /^https?$/,
  error: "must be an http:// or https:// address",
});

const envSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be a postgresql:// address",
  }),
  BETTER_AUTH_SECRET: z.string("is missing").min(32, "is too short"),
  BETTER_AUTH_URL: webAddress,
  ENGINE_URL: webAddress,
});

export type Env = z.infer<typeof envSchema>;

/** Names the broken settings but never their values, which can hold passwords. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".")} ${issue.message}`,
  );
  throw new Error(
    `Check web/.env against web/.env.example: ${problems.join("; ")}`,
  );
}

export const env = parseEnv(process.env);
