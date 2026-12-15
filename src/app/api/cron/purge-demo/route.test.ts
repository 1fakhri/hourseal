import { describe, expect, it } from "vitest";
import { createPurgeDemoHandler, PURGE_BATCH, PURGE_MAX_AGE_DAYS, PURGE_MAX_BATCHES, type PurgeStore } from "@/server/purgeDemoHandler";
import { SAMPLE_CASE_ID } from "@/server/sampleCase";

const NOW = Date.parse("2026-12-10T00:00:00Z");
const DAY = 86_400_000;
type CaseRow = { id: string; owner: string; is_demo: boolean; created: number };

type UserRow = { id: string; anonymous: boolean; created: number };
/** In memory, with the SQL function's rule (migration 0008): anonymous, older than the cutoff, owning no case. */
function memory(rows: CaseRow[], anonymous = new Set<string>(), extraUsers: UserRow[] = []) {
  const users: UserRow[] = [
    ...[...new Set(rows.map((r) => r.owner))].map((id) => ({ id, anonymous: anonymous.has(id), created: Math.min(...rows.filter((r) => r.owner === id).map((r) => r.created)) })),
    ...extraUsers,
  ];
  const deleted = { cases: [] as string[], users: [] as string[] };
  const calls = { users: [] as Array<{ days: number; limit: number }> };
  const store: PurgeStore = {
    async oldDemoCases(cutoffIso, limit, keep) {
      const cutoff = Date.parse(cutoffIso);
      return rows
        .filter((r) => r.is_demo && r.created < cutoff && !keep.includes(r.id))
        .slice(0, limit)
        .map((r) => ({ id: r.id, owner: r.owner }));
    },
    async deleteCasesWithPacks(ids) {
      for (const id of ids) {
        const i = rows.findIndex((r) => r.id === id);
        if (i >= 0) rows.splice(i, 1);
        deleted.cases.push(id);
      }
    },
    async purgeStaleAnonymousUsers(days, limit) {
      calls.users.push({ days, limit });
      const cutoff = NOW - days * DAY;
      const doomed = users.filter((u) => u.anonymous && u.created < cutoff && !rows.some((r) => r.owner === u.id)).slice(0, limit);
      for (const u of doomed) {
        users.splice(users.indexOf(u), 1);
        deleted.users.push(u.id);
      }
      return doomed.length;
    },
  };
  return { store, deleted, rows, users, calls };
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

  it("L-N2: also deletes anonymous users older than 7 days who never opened a case; never a recent or a real one", async () => {
    const m = memory([], new Set(), [
      { id: "anon-stale", anonymous: true, created: NOW - (PURGE_MAX_AGE_DAYS + 1) * DAY },
      { id: "anon-fresh", anonymous: true, created: NOW - (PURGE_MAX_AGE_DAYS - 1) * DAY },
      { id: "real-stale", anonymous: false, created: NOW - 90 * DAY },
    ]);
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ cases: 0, users: 1 });
    expect(m.deleted.users).toEqual(["anon-stale"]);
    expect(m.calls.users[0]).toEqual({ days: PURGE_MAX_AGE_DAYS, limit: PURGE_BATCH });
  });

  it("L-N2: loops the demo purge until nothing is left (more than one batch in one run)", async () => {
    const n = PURGE_BATCH * 2 + 20;
    const rows = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, owner: `u${i}`, is_demo: true, created: NOW - 9 * DAY }));
    const m = memory(rows, new Set(rows.map((r) => r.owner)));
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ cases: n, users: n });
    expect(m.rows).toEqual([]);
  });

  it("is bounded per run (a safe upper bound of batches)", async () => {
    const n = PURGE_BATCH * PURGE_MAX_BATCHES + 20;
    const rows = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, owner: `u${i}`, is_demo: true, created: NOW - 9 * DAY }));
    const m = memory(rows);
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(((await res.json()) as { cases: number }).cases).toBe(PURGE_BATCH * PURGE_MAX_BATCHES);
    expect(m.rows).toHaveLength(20);
  });

  // ruling R2: the landing's "Check the sample seal" opens one sample case's pack on production; it must outlive the
  // 7-day demo purge (judging runs past it). Only that case is kept, and its anonymous owner with it (it owns a case).
  it("R2: never deletes the permanent sample case, its pack or its owner; every other old demo case still goes", async () => {
    const m = memory(
      [
        { id: SAMPLE_CASE_ID, owner: "anon-sample", is_demo: true, created: NOW - 60 * DAY },
        { id: "old-demo", owner: "anon-old", is_demo: true, created: NOW - 60 * DAY },
      ],
      new Set(["anon-sample", "anon-old"]),
    );
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ cases: 1, users: 1 });
    expect(m.rows.map((r) => r.id)).toEqual([SAMPLE_CASE_ID]);
    expect(m.deleted.cases).toEqual(["old-demo"]);
    expect(m.deleted.users).toEqual(["anon-old"]);
  });

  it("R2: a kept case never stalls the batch loop (more than one batch of old cases besides it)", async () => {
    const n = PURGE_BATCH * 2 + 5;
    const rows = [
      { id: SAMPLE_CASE_ID, owner: "anon-sample", is_demo: true, created: NOW - 90 * DAY },
      ...Array.from({ length: n }, (_, i) => ({ id: `c${i}`, owner: `u${i}`, is_demo: true, created: NOW - 9 * DAY })),
    ];
    const m = memory(rows);
    const res = await handler(m.store)(req("Bearer s3cret"));
    expect(((await res.json()) as { cases: number }).cases).toBe(n);
    expect(m.rows.map((r) => r.id)).toEqual([SAMPLE_CASE_ID]);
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
