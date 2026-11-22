import { z } from "zod";

// "VAR=" in a .env file arrives as an empty string; for optional settings that means "not set".
const blankAsUnset = (value: unknown): unknown => (typeof value === "string" && value.trim() === "" ? undefined : value);

export const DEFAULT_CHAT_MODEL = "claude-opus-5-5";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),
  DATABASE_URL_TEST: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(16),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // Proxies in front of the app whose x-forwarded-for entries can be trusted. 0 trusts none.
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  // Integrated chat. Without the key the chat page explains that it is unavailable.
  // Anyone can sign up, and every chat message is paid with this key, so the chat only works for
  // the accounts whose e-mail is listed in CHAT_ALLOWED_EMAILS (comma-separated).
  ANTHROPIC_API_KEY: z.preprocess(blankAsUnset, z.string().trim().optional()),
  CHAT_ALLOWED_EMAILS: z
    .preprocess(blankAsUnset, z.string().default(""))
    .transform((list) => list.split(",").map((email) => email.trim().toLowerCase()).filter((email) => email !== "")),
  // Spending limits per account. Every message is a paid API call, so the defaults are low.
  CHAT_MESSAGES_PER_HOUR: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(1000).default(20)),
  CHAT_TOKENS_PER_DAY: z.preprocess(blankAsUnset, z.coerce.number().int().min(1000).max(100_000_000).default(150_000)),
  // Ceiling for one model answer (it includes the model's reasoning).
  CHAT_MAX_OUTPUT_TOKENS: z.preprocess(blankAsUnset, z.coerce.number().int().min(256).max(16_000).default(2000)),
  CHAT_MODEL: z.preprocess(blankAsUnset, z.string().trim().default(DEFAULT_CHAT_MODEL)),
  // Off: the chat only reads. On: it may also create and edit entries (never pay, receive or delete).
  CHAT_ALLOW_WRITES: z.preprocess(blankAsUnset, z.enum(["true", "false"]).default("false")).transform((value) => value === "true"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment variables (${problems}). See .env.example.`);
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
