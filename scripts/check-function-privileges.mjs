// DB-backed check (read-only, rolled back): a new function created by postgres must NOT be executable by
// anon/authenticated/PUBLIC by default, and get_public_pack must stay executable by anon. Never prints the URL.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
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
u.port = "5432"; // session mode
const client = new pg.Client({ connectionString: u.toString(), ssl: { ca: readFileSync(resolve(root, "supabase/prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true } });
await client.connect();
let ok = true;
const check = (name, got, want) => { const pass = got === want; ok &&= pass; console.log(pass ? "ok  " : "FAIL", name, got); };
try {
  const acl = await client.query("select pg_get_userbyid(defaclrole) as role, defaclnamespace::regnamespace::text as ns, defaclacl::text from pg_default_acl where defaclobjtype = 'f'");
  console.log("function default ACLs:", JSON.stringify(acl.rows));
  await client.query("begin");
  await client.query("create function public.zz_tmp_probe() returns int language sql as 'select 1'");
  for (const role of ["anon", "authenticated"]) {
    const r = await client.query("select has_function_privilege($1, 'public.zz_tmp_probe()', 'execute') as p", [role]);
    check(`new function executable by ${role}`, r.rows[0].p, false);
  }
  const pub = await client.query("select has_function_privilege('public', 'public.zz_tmp_probe()', 'execute') as p");
  check("new function executable by PUBLIC", pub.rows[0].p, false);
  const own = await client.query("select has_function_privilege('postgres', 'public.zz_tmp_probe()', 'execute') as p");
  check("owner can still execute", own.rows[0].p, true);
  await client.query("rollback");
  for (const role of ["anon", "authenticated"]) {
    const r = await client.query("select has_function_privilege($1, 'public.get_public_pack(text)', 'execute') as p", [role]);
    check(`get_public_pack executable by ${role}`, r.rows[0].p, true);
  }
} finally {
  await client.query("rollback").catch(() => {});
  await client.end();
}
process.exit(ok ? 0 : 1);
