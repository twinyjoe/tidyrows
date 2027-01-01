import { createPrivateKey } from "node:crypto";
import { z } from "zod";

const webAddress = z.url({
  protocol: /^https?$/,
  error: "must be an http:// or https:// address",
});

/** Reads one line of base64. A key object also hides its value when logged. */
const ed25519PrivateKey = z.string("is missing").transform((value, context) => {
  try {
    const key = createPrivateKey({
      key: Buffer.from(value, "base64"),
      format: "der",
      type: "pkcs8",
    });
    if (key.asymmetricKeyType === "ed25519") return key;
  } catch {
    // Reported below, like a key of another type.
  }
  context.addIssue("must be an Ed25519 private key");
  return z.NEVER;
});

const envSchema = z
  .object({
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: "must be a postgresql:// address",
    }),
    BETTER_AUTH_SECRET: z.string("is missing").min(32, "is too short"),
    BETTER_AUTH_URL: webAddress,
    ENGINE_URL: webAddress,
    ENGINE_TOKEN_PRIVATE_KEY: ed25519PrivateKey,
    // Vercel sends it when it starts the daily cleanup. Missing: nobody can.
    CRON_SECRET: z.string().min(32, "is too short").optional(),
    // Off on the live site: without emails, nobody can confirm an address or
    // reset a password there.
    EMAIL_LOGIN: z.enum(["on", "off"], "must be on or off").default("on"),
    // Missing or empty: that provider's button does not show.
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
  })
  .superRefine((settings, context) => {
    for (const provider of ["GOOGLE", "GITHUB"] as const) {
      const id = `${provider}_CLIENT_ID` as const;
      const secret = `${provider}_CLIENT_SECRET` as const;
      if (Boolean(settings[id]) === Boolean(settings[secret])) continue;
      context.addIssue({
        code: "custom",
        path: [settings[id] ? secret : id],
        message: "is missing",
      });
    }
    const hasProvider = settings.GOOGLE_CLIENT_ID || settings.GITHUB_CLIENT_ID;
    if (settings.EMAIL_LOGIN === "off" && !hasProvider) {
      context.addIssue({
        code: "custom",
        path: ["EMAIL_LOGIN"],
        message: "can be off only with Google or GitHub, or nobody can log in",
      });
    }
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
