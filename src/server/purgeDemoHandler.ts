import "server-only";
// GET /api/cron/purge-demo (Vercel Cron, daily): deletes demo cases older than 7 days with their packs, then the
// anonymous users left with no case. Protected by `Authorization: Bearer ${CRON_SECRET}` (Vercel sends it); with no
// secret configured every call is refused. Nothing about the rows is logged: only counts.
import { timingSafeEqual } from "node:crypto";

export const PURGE_MAX_AGE_DAYS = 7;
export const PURGE_BATCH = 500;

export type PurgeStore = {
  oldDemoCases(cutoffIso: string, limit: number): Promise<Array<{ id: string; owner: string }>>;
  /** Removes the cases and their packs (packs reference each other within a case: handled by the store). */
  deleteCasesWithPacks(caseIds: string[]): Promise<void>;
  /** Of `owners`, the anonymous users that own no case any more. */
  anonymousOwnersWithoutCases(owners: string[]): Promise<string[]>;
  deleteUser(id: string): Promise<void>;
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
      const cutoff = new Date(now() - PURGE_MAX_AGE_DAYS * 86_400_000).toISOString();
      const old = await deps.store.oldDemoCases(cutoff, PURGE_BATCH);
      if (old.length) await deps.store.deleteCasesWithPacks(old.map((c) => c.id));
      const gone = old.length ? await deps.store.anonymousOwnersWithoutCases([...new Set(old.map((c) => c.owner))]) : [];
      for (const id of gone) await deps.store.deleteUser(id);
      log({ cases: old.length, users: gone.length });
      return reply(200, { cases: old.length, users: gone.length });
    } catch {
      log({ failed: true });
      return reply(500, { error: "Something went wrong, try again" });
    }
  };
}
