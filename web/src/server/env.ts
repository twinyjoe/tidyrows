import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be a postgresql:// address",
  }),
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
