import { z } from "zod";

/** Values shipped in .env.example. loadEnv refuses any variable still equal to one of these. */
export const ENV_PLACEHOLDERS = {
  NEXT_PUBLIC_SUPABASE_URL: "https://your-project-ref.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "your-supabase-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "your-supabase-service-role-key",
  SUPABASE_DB_URL:
    "postgresql://postgres.your-project-ref:your-db-password@aws-0-region.pooler.supabase.com:6543/postgres",
  GEMINI_API_KEY: "your-gemini-key",
  GROQ_API_KEY: "your-groq-key",
} as const;

type PlaceholderKey = keyof typeof ENV_PLACEHOLDERS;

const required = (key: PlaceholderKey) =>
  z
    .string({ error: `${key} is required` })
    .min(1, `${key} must not be empty`)
    .refine((v) => v !== ENV_PLACEHOLDERS[key], `${key} still has the .env.example placeholder value`);

const optionalKey = (key: PlaceholderKey) =>
  z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine((v) => v === undefined || v !== ENV_PLACEHOLDERS[key], `${key} still has the .env.example placeholder value`);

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
  GEMINI_MODELS: withDefault("gemini-3.5-flash-lite,gemini-4-hydrogen,gemini-3.1-flash-lite"),
  TSA_PRIMARY: withDefault("https://freetsa.org/tsr"),
  TSA_FALLBACK: withDefault("http://timestamp.digicert.com"),
});

export type Env = z.infer<typeof schema>;

/** Validate an env source. Error messages name the variables, never their values. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join("\n")}`);
  }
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
