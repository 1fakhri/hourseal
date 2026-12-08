import "server-only";
import { z } from "zod";

/** Values shipped in .env.example. loadEnv refuses any variable that equals, starts with or contains one. */
export const ENV_PLACEHOLDERS = {
  NEXT_PUBLIC_SUPABASE_URL: "https://your-project-ref.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "your-supabase-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "your-supabase-service-role-key",
  SUPABASE_DB_URL:
    "postgresql://postgres.your-project-ref:your-db-password@aws-0-region.pooler.supabase.com:6543/postgres",
  GEMINI_API_KEY: "your-gemini-key",
  GROQ_API_KEY: "your-groq-key",
  CRON_SECRET: "your-cron-secret-min-32-chars-random",
} as const;

type PlaceholderKey = keyof typeof ENV_PLACEHOLDERS;

/** Pieces of the placeholder text that must never appear in a real value (the db host/password parts of the URL). */
const PLACEHOLDER_PARTS = ["your-project-ref", "your-db-password", "aws-0-region"];
/** Whole-value defaults (never substring-matched: a real password or key may contain "test" or "xxx"). */
const DEFAULT_VALUES = /^(?:x{3,}|changeme|example|placeholder|test)$/i;
/** Prefixes of template values. */
const DEFAULT_PREFIXES = ["your-", "changeme"];

/** A value with surrounding whitespace and one pair of quotes removed (a pasted `KEY="value"` line). */
const clean = (v: string) => v.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();

function isPlaceholder(key: PlaceholderKey, raw: string): boolean {
  const v = clean(raw).toLowerCase();
  const own = ENV_PLACEHOLDERS[key].toLowerCase();
  // "contains" applies only to the exact .env.example texts (and the URL pieces they are made of)
  const examples = [own, ...Object.values(ENV_PLACEHOLDERS).map((x) => x.toLowerCase()), ...PLACEHOLDER_PARTS];
  return (
    examples.some((e) => v.includes(e)) ||
    DEFAULT_VALUES.test(v) ||
    DEFAULT_PREFIXES.some((p) => v.startsWith(p))
  );
}

const NOT_REAL = (key: string) => `${key} still has a .env.example or placeholder value`;

const required = (key: PlaceholderKey) =>
  z
    .string({ error: `${key} is required` })
    .min(1, `${key} must not be empty`)
    .refine((v) => !isPlaceholder(key, v), NOT_REAL(key))
    .transform(clean);

const optionalKey = (key: PlaceholderKey) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? undefined : v))
    .refine((v) => v === undefined || !isPlaceholder(key, v), NOT_REAL(key))
    .transform((v) => (v === undefined ? undefined : clean(v)));

const withDefault = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? fallback : v));

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: required("NEXT_PUBLIC_SUPABASE_URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  SUPABASE_SERVICE_ROLE_KEY: required("SUPABASE_SERVICE_ROLE_KEY"),
  SUPABASE_DB_URL: required("SUPABASE_DB_URL"),
  GEMINI_API_KEY: required("GEMINI_API_KEY"),
  GROQ_API_KEY: optionalKey("GROQ_API_KEY"),
  GEMINI_MODELS: withDefault("gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.6-flash,gemini-3.1-flash-lite"),
  // DigiCert first: FreeTSA has refused every request since 6 Dec 2026 (see server/timestamp.ts)
  TSA_PRIMARY: withDefault("http://timestamp.digicert.com"),
  TSA_FALLBACK: withDefault("https://freetsa.org/tsr"),
  // Vercel Cron's bearer secret. Required in production (checked in loadEnv); optional elsewhere.
  CRON_SECRET: optionalKey("CRON_SECRET"),
});

const URL_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_DB_URL"] as const;

export type Env = z.infer<typeof schema>;

/** Validate an env source. Error messages name the variables, never their values. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  const lines = result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  if (result.success) {
    const e = result.data;
    for (const k of URL_KEYS) if (!URL.canParse(e[k])) lines.push(`${k}: is not a valid URL`);
    if (e.SUPABASE_SERVICE_ROLE_KEY === e.NEXT_PUBLIC_SUPABASE_ANON_KEY)
      lines.push("SUPABASE_SERVICE_ROLE_KEY: must not equal the anon key");
    // CRON_SECRET guards the purge route; without it demo data would never be deleted
    // (Vercel preview deployments run no crons and do not carry the production secret)
    if (source.NODE_ENV === "production" && source.VERCEL_ENV !== "preview" && !e.CRON_SECRET) lines.push("CRON_SECRET: is required in production");
    if (e.CRON_SECRET !== undefined && e.CRON_SECRET.length < 32)
      lines.push("CRON_SECRET: must be at least 32 characters");
  }
  if (lines.length || !result.success) throw new Error(`Invalid environment:\n${lines.join("\n")}`);
  return result.data;
}

let cached: Env | undefined;

/** Lazily validated env for server code. Do not import from client components. */
export const env: Env = new Proxy({} as Env, {
  get(_t, prop) {
    cached ??= loadEnv();
    return cached[prop as keyof Env];
  },
});
