// One anonymous Supabase session per test run, shared by every worker through a file (Supabase allows
// 30 anonymous sign-ups per hour per IP, refilled slowly). Tests that open cases get its auth cookies before
// /start, so the app finds a session and skips signInAnonymously; one test still takes the real sign-in path.
// The teardown removes the user and its cases. Test-only.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createHmac } from "node:crypto";
import pg from "pg";

export const SESSION_FILE = resolve(__dirname, "../test-results/.shared-anon-session.json");

const envFile = resolve(__dirname, "../.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export type SharedSession = { userId: string; cookies: Array<{ name: string; value: string }> };

/**
 * Test-only: local runs open more cases per hour than /api/case allows from one IP (30), and the local server
 * shares the PRODUCTION Postgres limiter store. Deletes exactly two rows: the case-route and pre-auth buckets of
 * the local IP (127.0.0.1, what clientIp returns off Vercel), keyed the same way the limiter keys them (HMAC of
 * the service role key). No other row, so no real user's budget is touched. (The shared session is brand new
 * each run, so its per-session bucket is empty.)
 */
async function resetCaseLimiter() {
  const url = process.env.SUPABASE_DB_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) return;
  const h = (k: string) => createHmac("sha256", `rate-limit:${secret}`).update(k).digest("hex");
  const keys = [`case_ip:${h("ip:127.0.0.1")}`, `pre_ip:${h("pre:127.0.0.1")}`];
  const client = new pg.Client({
    connectionString: url,
    ssl: { ca: readFileSync(resolve(__dirname, "../supabase/prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true },
  });
  try {
    await client.connect();
    await client.query("delete from private.rate_limits where key = any($1::text[])", [keys]);
  } catch {
    console.warn("local limiter buckets not reset (database not reachable); a run may hit 429 on opening cases");
  } finally {
    await client.end().catch(() => {});
  }
}

export default async function globalSetup() {
  await resetCaseLimiter();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const anon = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.signInAnonymously();
  if (error || !data.session) {
    console.warn(`shared anonymous session not created (${error?.message}); tests will sign in themselves`);
    return;
  }
  // @supabase/ssr cookie format: "base64-" + base64url(JSON session), chunked at 3180 characters
  const key = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const value = "base64-" + Buffer.from(JSON.stringify(data.session)).toString("base64url");
  const chunks = value.match(/.{1,3180}/g)!;
  const cookies = chunks.length === 1 ? [{ name: key, value }] : chunks.map((c, i) => ({ name: `${key}.${i}`, value: c }));
  mkdirSync(dirname(SESSION_FILE), { recursive: true });
  writeFileSync(SESSION_FILE, JSON.stringify({ userId: data.session.user.id, cookies } satisfies SharedSession));
}

export async function globalTeardown() {
  if (!existsSync(SESSION_FILE)) return;
  const { userId } = JSON.parse(readFileSync(SESSION_FILE, "utf8")) as SharedSession;
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  await admin.from("cases").delete().eq("owner", userId);
  await admin.auth.admin.deleteUser(userId);
  rmSync(SESSION_FILE, { force: true });
}
