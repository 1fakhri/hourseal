import { describe, expect, it } from "vitest";
import { createPurgeDemoHandler, PURGE_BATCH, PURGE_MAX_AGE_DAYS, type PurgeStore } from "@/server/purgeDemoHandler";

const NOW = Date.parse("2026-12-10T00:00:00Z");
const DAY = 86_400_000;
type CaseRow = { id: string; owner: string; is_demo: boolean; created: number };

function memory(rows: CaseRow[], anonymous = new Set<string>()) {
  const users = new Set(rows.map((r) => r.owner));
  const deleted = { cases: [] as string[], users: [] as string[] };
  const store: PurgeStore = {
    async oldDemoCases(cutoffIso, limit) {
      const cutoff = Date.parse(cutoffIso);
      return rows.filter((r) => r.is_demo && r.created < cutoff).slice(0, limit).map((r) => ({ id: r.id, owner: r.owner }));
    },
    async deleteCasesWithPacks(ids) {
      for (const id of ids) {
        const i = rows.findIndex((r) => r.id === id);
        if (i >= 0) rows.splice(i, 1);
        deleted.cases.push(id);
      }
    },
    async anonymousOwnersWithoutCases(owners) {
      return owners.filter((o) => anonymous.has(o) && !rows.some((r) => r.owner === o));
    },
    async deleteUser(id) {
      users.delete(id);
      deleted.users.push(id);
    },
  };
  return { store, deleted, rows };
}
const req = (auth?: string) => new Request("http://x/api/cron/purge-demo", { headers: auth ? { authorization: auth } : {} });
const handler = (store: PurgeStore, secret: string | undefined = "s3cret") =>
  createPurgeDemoHandler({ store, secret: () => secret, now: () => NOW, log: () => {} });

describe("GET /api/cron/purge-demo", () => {
  it("401 without a secret, with a wrong one, and when no secret is configured", async () => {
    const m = memory([{ id: "a", owner: "u", is_demo: true, created: NOW - 30 * DAY }]);
    expect((await handler(m.store)(req())).status).toBe(401);
    expect((await handler(m.store)(req("Bearer nope"))).status).toBe(401);
    expect((await handler(m.store)(req("s3cret"))).status).toBe(401);
    expect((await handler(m.store, undefined)(req("Bearer undefined"))).status).toBe(401);
    expect((await handler(m.store, "")(req("Bearer "))).status).toBe(401);
    expect(m.deleted.cases).toEqual([]);
  });

  it("deletes only is_demo cases older than 7 days", async () => {
    const m = memory([
      { id: "old-demo", owner: "u1", is_demo: true, created: NOW - (PURGE_MAX_AGE_DAYS + 1) * DAY },
      { id: "new-demo", owner: "u2", is_demo: true, created: NOW - (PURGE_MAX_AGE_DAYS - 1) * DAY },
      { id: "old-real", owner: "u3", is_demo: false, created: NOW - 90 * DAY },
    ]);
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(m.deleted.cases).toEqual(["old-demo"]);
    expect(m.rows.map((r) => r.id).sort()).toEqual(["new-demo", "old-real"]);
    expect(await res.json()).toEqual({ cases: 1, users: 0 });
  });

  it("deletes anonymous owners left with no cases, never one that still has a case or is not anonymous", async () => {
    const m = memory(
      [
        { id: "d1", owner: "anon-empty", is_demo: true, created: NOW - 10 * DAY },
        { id: "d2", owner: "anon-busy", is_demo: true, created: NOW - 10 * DAY },
        { id: "keep", owner: "anon-busy", is_demo: false, created: NOW - 1 * DAY },
        { id: "d3", owner: "real-user", is_demo: true, created: NOW - 10 * DAY },
      ],
      new Set(["anon-empty", "anon-busy"]),
    );
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ cases: 3, users: 1 });
    expect(m.deleted.users).toEqual(["anon-empty"]);
  });

  it("is bounded per run", async () => {
    const rows = Array.from({ length: PURGE_BATCH + 20 }, (_, i) => ({ id: `c${i}`, owner: `u${i}`, is_demo: true, created: NOW - 9 * DAY }));
    const m = memory(rows);
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(((await res.json()) as { cases: number }).cases).toBe(PURGE_BATCH);
  });

  it("500 with a generic message when the store fails", async () => {
    const m = memory([]);
    m.store.oldDemoCases = async () => {
      throw new Error("db detail");
    };
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("db detail");
  });
});
