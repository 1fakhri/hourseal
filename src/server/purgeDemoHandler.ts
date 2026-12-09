import "server-only";
// GET /api/cron/purge-demo (Vercel Cron, daily): deletes demo cases older than 7 days with their packs, batch after
// batch until none is left (at most PURGE_MAX_BATCHES batches, inside a time budget), then every anonymous user older
// than 7 days who owns no case (one SQL function, migration 0008: decides and deletes in one statement, so a case
// created meanwhile is never orphaned; security review gate 2, L-N2 and L12). Protected by `Authorization: Bearer ${CRON_SECRET}` (Vercel sends it); with no
// secret configured every call is refused. Nothing about the rows is logged: only counts.
import { timingSafeEqual } from "node:crypto";

export const PURGE_MAX_AGE_DAYS = 7;
export const PURGE_BATCH = 500;
/** Safe upper bound per run (each loop): 20 x 500 = 10,000 rows a day, well inside the route's 60 s. */
export const PURGE_MAX_BATCHES = 20;
/** No new batch starts after this long (the route's maxDuration is 60 s). */
export const PURGE_BUDGET_MS = 45_000;

export type PurgeStore = {
  oldDemoCases(cutoffIso: string, limit: number): Promise<Array<{ id: string; owner: string }>>;
  /** Removes the cases and their packs (packs reference each other within a case: handled by the store). */
  deleteCasesWithPacks(caseIds: string[]): Promise<void>;
  /** Deletes up to `limit` anonymous users older than `olderThanDays` who own no case; returns how many. */
  purgeStaleAnonymousUsers(olderThanDays: number, limit: number): Promise<number>;
};

export type PurgeDeps = {
  store: PurgeStore;
  secret: () => string | undefined;
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
};

const defaultLog = (line: Record<string, unknown>) => console.info(JSON.stringify({ route: "purge-demo", ...line }));
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice("Bearer ".length));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createPurgeDemoHandler(deps: PurgeDeps) {
  const log = deps.log ?? defaultLog;
  const now = deps.now ?? Date.now;
  return async function GET(req: Request): Promise<Response> {
    if (!authorized(req.headers.get("authorization"), deps.secret())) return reply(401, { error: "Not allowed" });
    try {
      const t0 = Date.now();
      const inBudget = () => Date.now() - t0 < PURGE_BUDGET_MS;
      const cutoff = new Date(now() - PURGE_MAX_AGE_DAYS * 86_400_000).toISOString();
      let cases = 0;
      for (let b = 0; b < PURGE_MAX_BATCHES && inBudget(); b++) {
        const old = await deps.store.oldDemoCases(cutoff, PURGE_BATCH);
        if (!old.length) break;
        await deps.store.deleteCasesWithPacks(old.map((c) => c.id));
        cases += old.length;
        if (old.length < PURGE_BATCH) break;
      }
      // the demo owners just emptied are among them (a demo case is as old as its anonymous session)
      let users = 0;
      for (let b = 0; b < PURGE_MAX_BATCHES && inBudget(); b++) {
        const n = await deps.store.purgeStaleAnonymousUsers(PURGE_MAX_AGE_DAYS, PURGE_BATCH);
        users += n;
        if (n < PURGE_BATCH) break;
      }
      log({ cases, users });
      return reply(200, { cases, users });
    } catch {
      log({ failed: true });
      return reply(500, { error: "Something went wrong, try again" });
    }
  };
}
