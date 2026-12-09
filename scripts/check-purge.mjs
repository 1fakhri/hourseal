// DB-backed check of migration 0008 (security review gate 2, L-N2), all inside a transaction that is rolled back:
// public.purge_stale_anonymous_users deletes an anonymous user older than 7 days who owns no case, and never one with a
// case, a recent one or a non-anonymous one; only service_role may execute it; a case for a missing owner is refused.
// Never prints the URL or any row. Exit code 1 on any failure.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import pg from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let url = process.env.SUPABASE_DB_URL;
if (!url) {
  for (const l of readFileSync(resolve(root, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = l.match(/^SUPABASE_DB_URL\s*=\s*(.*)$/);
    if (m) url = m[1].replace(/^["']|["']$/g, "");
  }
}
const u = new URL(url);
// this script runs the purge (rolled back) against whatever the URL names: only ever the personal project
const REF = "ydwglyobuxigswdculbw";
if (u.hostname !== `db.${REF}.supabase.co` && decodeURIComponent(u.username) !== `postgres.${REF}`) {
  console.error(`refusing: SUPABASE_DB_URL is not project ${REF}`);
  process.exit(1);
}
u.port = "5432"; // session mode
const client = new pg.Client({ connectionString: u.toString(), ssl: { ca: readFileSync(resolve(root, "supabase/prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true } });
await client.connect();
let ok = true;
const check = (name, got, want) => {
  const pass = got === want;
  ok &&= pass;
  console.log(pass ? "ok  " : "FAIL", name, got);
};
const ids = { staleEmpty: randomUUID(), staleWithCase: randomUUID(), fresh: randomUUID(), staleReal: randomUUID() };
const user = (id, anonymous, daysOld) =>
  client.query(
    "insert into auth.users (id, aud, role, is_anonymous, created_at, updated_at) values ($1, 'authenticated', 'authenticated', $2, now() - make_interval(days => $3), now())",
    [id, anonymous, daysOld],
  );
const exists = async (id) => (await client.query("select 1 from auth.users where id = $1", [id])).rowCount === 1;
try {
  for (const role of ["anon", "authenticated"]) {
    const r = await client.query("select has_function_privilege($1, 'public.purge_stale_anonymous_users(integer, integer)', 'execute') as p", [role]);
    check(`purge function executable by ${role}`, r.rows[0].p, false);
  }
  const pub = await client.query("select has_function_privilege('public', 'public.purge_stale_anonymous_users(integer, integer)', 'execute') as p");
  check("purge function executable by PUBLIC", pub.rows[0].p, false);
  const svc = await client.query("select has_function_privilege('service_role', 'public.purge_stale_anonymous_users(integer, integer)', 'execute') as p");
  check("purge function executable by service_role", svc.rows[0].p, true);

  await client.query("begin");
  await user(ids.staleEmpty, true, 8);
  await user(ids.staleWithCase, true, 8);
  await user(ids.fresh, true, 6);
  await user(ids.staleReal, false, 90);
  await client.query("insert into public.cases (owner, country, is_demo) values ($1, 'in', false)", [ids.staleWithCase]);
  await client.query("select public.purge_stale_anonymous_users(7, 5000)");
  check("stale anonymous user with no case deleted", await exists(ids.staleEmpty), false);
  check("stale anonymous user with a case kept", await exists(ids.staleWithCase), true);
  check("recent anonymous user kept", await exists(ids.fresh), true);
  check("non-anonymous user kept", await exists(ids.staleReal), true);
  await client.query("savepoint fk");
  let refused = false;
  try {
    await client.query("insert into public.cases (owner, country) values ($1, 'in')", [ids.staleEmpty]);
  } catch {
    refused = true;
  }
  check("a case for a deleted owner is refused (foreign key)", refused, true);
  await client.query("rollback to savepoint fk");
  let bad = false;
  try {
    await client.query("select public.purge_stale_anonymous_users(0, 10)");
  } catch {
    bad = true;
  }
  check("an age under 1 day is refused", bad, true);
} finally {
  await client.query("rollback").catch(() => {});
  await client.end();
}
if (!ok) process.exit(1);
