import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** TLS config for Supabase Postgres connections: pinned Supabase root CA, verification on. */
export function pgSsl(root = process.cwd()): { ca: string; rejectUnauthorized: true } {
  return { ca: readFileSync(resolve(root, "supabase/prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true };
}
