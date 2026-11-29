import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../../supabase/migrations/0005_cases_server_insert.sql", import.meta.url), "utf8")
  .replace(/--.*$/gm, "")
  .toLowerCase();

describe("migration 0005 (M1 + L10)", () => {
  it("drops the client insert policy and revokes insert on cases from anon and authenticated", () => {
    expect(sql).toMatch(/drop policy if exists cases_owner_insert on public\.cases/);
    expect(sql).toMatch(/revoke all on public\.cases from anon, authenticated/);
    expect(sql).not.toMatch(/grant insert/);
  });
  it("keeps only select for authenticated on cases and packs", () => {
    expect(sql).toMatch(/grant select on public\.cases to authenticated/);
    expect(sql).toMatch(/grant select on public\.packs to authenticated/);
  });
  it("caps cases per owner with a before insert trigger", () => {
    expect(sql).toMatch(/create trigger \w+\s+before insert on public\.cases/);
    expect(sql).toMatch(/>= 50/);
    expect(sql).toMatch(/raise exception/);
  });
  it("drops the anon grant on the view and narrows future default privileges", () => {
    expect(sql).toMatch(/revoke all on public\.public_packs from anon, authenticated/);
    expect(sql).toMatch(/alter default privileges/);
  });
});

describe("migration 0006", () => {
  const sql6 = readFileSync(new URL("../../supabase/migrations/0006_function_privileges_cases_index.sql", import.meta.url), "utf8")
    .replace(/--.*$/gm, "")
    .toLowerCase();
  it("revokes default function EXECUTE from public and indexes cases.owner", () => {
    expect(sql6).toMatch(/alter default privileges for role postgres in schema public revoke execute on functions from public/);
    expect(sql6).toMatch(/create index if not exists cases_owner_idx on public\.cases \(owner\)/);
  });
});
