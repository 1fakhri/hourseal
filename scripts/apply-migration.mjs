// Applies supabase/migrations/*.sql to SUPABASE_DB_URL (read from .env.local). Never prints the URL.
// `node scripts/apply-migration.mjs 0008` applies only the files whose name starts with the given prefixes (re-running
// every file would briefly undo later revocations, e.g. 0001's insert policy before 0005 drops it again).
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readEnvLocal() {
  const out = {};
  for (const line of readFileSync(resolve(root, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const url = process.env.SUPABASE_DB_URL ?? readEnvLocal().SUPABASE_DB_URL;
if (!url) {
  console.error("SUPABASE_DB_URL is not set (.env.local)");
  process.exit(1);
}

const dir = resolve(root, "supabase/migrations");
const only = process.argv.slice(2);
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql") && (!only.length || only.some((p) => f.startsWith(p))))
  .sort();
if (!files.length) {
  console.error("no migration matches", only.join(" "));
  process.exit(1);
}

async function run(connectionString) {
  const client = new pg.Client({ connectionString, ssl: { ca: readFileSync(resolve(root, "supabase/prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true } });
  await client.connect();
  try {
    for (const f of files) {
      // one transaction per file: a failing statement leaves nothing half applied
      await client.query("begin");
      try {
        await client.query(readFileSync(resolve(dir, f), "utf8"));
        await client.query("commit");
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      }
      console.log(`applied ${f}`);
    }
    const { rows } = await client.query(
      "select table_name from information_schema.tables where (table_schema, table_name) in (('public','cases'),('public','packs'),('private','rate_limits')) order by 1",
    );
    console.log("tables:", rows.map((r) => r.table_name).join(", "));
    const v = await client.query("select to_regclass('public.public_packs') as v, to_regproc('public.get_public_pack') as f");
    console.log("view:", v.rows[0].v, "function:", v.rows[0].f);
  } finally {
    await client.end();
  }
}

try {
  await run(url);
} catch (e) {
  // Transaction pooler (6543) can reject DDL; retry on session mode (5432) with the same host.
  const u = new URL(url);
  if (u.port === "6543") {
    u.port = "5432";
    console.log("retrying on session mode (5432)");
    await run(u.toString());
  } else {
    console.error("migration failed:", e.message);
    process.exit(1);
  }
}
