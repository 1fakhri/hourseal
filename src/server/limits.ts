// Attempt limiters for the costly endpoints (security-recipes §1). One module, used by /api/extract
// , /api/seal and /api/demo-case:
// - reserve first: points are taken before the body is read or anything costly runs;
// - narrow before wide: the per-session limit is charged before the per-IP one, so an exhausted
//   session cannot burn its IP's shared budget;
// - refund only what the handler marks as refused before the costly step (validation, ownership),
//   only the point this request took, in the same window; never after the model / TSA call ran;
// - one generic refusal.
// The per-session limit is a hard limit (not the recipe's per-account growing delay): a session is
// an anonymous Supabase session only its holder can use, so nobody can lock someone else out.
import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { Pool } from "pg";
import {
  RateLimiterMemory,
  RateLimiterPostgres,
  RateLimiterRes,
  type RateLimiterAbstract,
} from "rate-limiter-flexible";
import { env } from "./env";
import { pgSsl } from "./pgSsl";

export const LIMITS = {
  extract: { session: 20, ip: 60, duration: 3600 },
  seal: { session: 10, ip: 30, duration: 3600 },
  demo: { session: 20, ip: 60, duration: 3600 },
  case: { session: 10, ip: 30, duration: 3600 },
} as const;
/** Pre-auth per-IP budget, charged before the session lookup (every costly route, one shared bucket). Never refunded. */
export const PRE_AUTH = { ip: 300, duration: 3600 } as const;
export type LimitKind = keyof typeof LIMITS;

export const SLOW_DOWN_MESSAGE = "Too many tries, wait a moment";

export type LimiterFactory = (o: { keyPrefix: string; points: number; duration: number }) => RateLimiterAbstract;
export type RunContext = { refund(): Promise<void> };
export type SlowDown = { error: "SLOW_DOWN"; /** whole seconds until the refused window resets */ retryAfter: number };
export type Guarded = {
  <T>(
    sessionId: string,
    ip: string,
    kind: LimitKind,
    run: (ctx: RunContext) => Promise<T>,
  ): Promise<SlowDown | { result: T }>;
  /**
   * The cheapest check, charged BEFORE the session lookup (a lookup is a call to the Auth server): a per-IP
   * bucket (IPv6 by /64). false = over budget, answer 429 without looking the session up. Not refunded.
   */
  pre(ip: string): Promise<{ ok: true } | SlowDown>;
};

/**
 * The per-IP limiter key. IPv4 as-is; IPv6 by its /64 prefix, because one subscriber usually gets a
 * whole /64 and can rotate through it freely (anonymous sessions are free, so the IP limit is the
 * real cap on provider quota). IPv4-mapped IPv6 counts as the IPv4 address.
 */
export function ipBucket(ip: string): string {
  const bare = ip.trim().replace(/%.*$/, ""); // drop a zone id (fe80::1%eth0)
  if (isIP(bare) === 4) return bare;
  if (isIP(bare) !== 6) return ip;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(bare);
  if (mapped) return mapped[1];
  const [head, tail = ""] = bare.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = bare.includes("::") ? (tail ? tail.split(":") : []) : [];
  // an embedded IPv4 tail takes two groups
  const groups = (xs: string[]) => xs.reduce((n, g) => n + (g.includes(".") ? 2 : 1), 0);
  const full = bare.includes("::") ? [...h, ...Array(8 - groups(h) - groups(t)).fill("0"), ...t] : h;
  return full.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":") + "::/64";
}

// Refund only the point this request took, in the same window, never below zero.
async function refundOne(l: RateLimiterAbstract, key: string, took: RateLimiterRes) {
  const now = await l.get(key);
  if (now && now.consumedPoints > 0 && now.msBeforeNext <= took.msBeforeNext) await l.reward(key, 1);
}

export function createGuard(factory: LimiterFactory, opts: { hashKey?: (k: string) => string } = {}): Guarded {
  const hash = opts.hashKey ?? ((k: string) => k);
  const made = new Map<string, RateLimiterAbstract>();
  const limiter = (kind: LimitKind, scope: "session" | "ip") => {
    const keyPrefix = `${kind}_${scope}`;
    let l = made.get(keyPrefix);
    if (!l) {
      l = factory({ keyPrefix, points: LIMITS[kind][scope], duration: LIMITS[kind].duration });
      made.set(keyPrefix, l);
    }
    return l;
  };

  const preL = () => {
    let l = made.get("pre_ip");
    if (!l) {
      l = factory({ keyPrefix: "pre_ip", points: PRE_AUTH.ip, duration: PRE_AUTH.duration });
      made.set("pre_ip", l);
    }
    return l;
  };
  const retryAfterOf = (r: RateLimiterRes) => Math.max(1, Math.ceil(r.msBeforeNext / 1000));

  const guarded = async function guarded(sessionId, ip, kind, run) {
    const sessionL = limiter(kind, "session");
    const ipL = limiter(kind, "ip");
    const sKey = hash(`s:${sessionId}`);
    const iKey = hash(`ip:${ipBucket(ip)}`);

    let rs: RateLimiterRes | undefined;
    let ri: RateLimiterRes | undefined;
    try {
      rs = await sessionL.consume(sKey);
      ri = await ipL.consume(iKey);
    } catch (e) {
      if (rs) await refundOne(sessionL, sKey, rs);
      if (e instanceof RateLimiterRes) return { error: "SLOW_DOWN" as const, retryAfter: retryAfterOf(e) };
      throw e; // store failure without insurance: the caller answers with a generic error
    }

    let refunded = false;
    const ctx: RunContext = {
      async refund() {
        if (refunded) return;
        refunded = true;
        await refundOne(sessionL, sKey, rs!);
        await refundOne(ipL, iKey, ri!);
      },
    };
    return { result: await run(ctx) };
  } as Guarded;

  guarded.pre = async (ip) => {
    try {
      await preL().consume(hash(`pre:${ipBucket(ip)}`));
      return { ok: true as const };
    } catch (e) {
      if (e instanceof RateLimiterRes) return { error: "SLOW_DOWN" as const, retryAfter: retryAfterOf(e) };
      throw e;
    }
  };
  return guarded;
}

// ---- production: Postgres store (Supabase) ----

let pool: Pool | undefined;
let cleanupOwner: string | undefined;

function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: env.SUPABASE_DB_URL,
      ssl: pgSsl(), // pinned Supabase CA, rejectUnauthorized: true
      max: 2,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on("error", () => {}); // idle-client errors must not crash the function; queries still reject
  }
  return pool;
}

const postgresFactory: LimiterFactory = (o) => {
  const p = getPool();
  // The transaction pooler (:6543) cannot hold named prepared statements across transactions, so
  // the library's statement names are dropped: every query runs as an unnamed parameterized query.
  const storeClient = {
    query: (q: { text: string; values?: unknown[] }) => p.query({ text: q.text, values: q.values }),
  };
  cleanupOwner ??= o.keyPrefix;
  return new RateLimiterPostgres({
    ...o,
    storeClient,
    storeType: "pool",
    schemaName: "private",
    tableName: "rate_limits", // created by supabase/migrations/0003_rate_limits.sql
    tableCreated: true,
    clearExpiredByTimeout: cleanupOwner === o.keyPrefix, // one cleanup timer is enough (same table)
    // If Postgres is unreachable, keep limiting per instance instead of failing open or closed.
    insuranceLimiter: new RateLimiterMemory(o),
  });
};

// Session ids and IPs are stored only as keyed hashes (an IP is personal data; a plain hash of an
// IPv4 address is trivially reversible).
const hmacKey = (k: string) =>
  createHmac("sha256", `rate-limit:${env.SUPABASE_SERVICE_ROLE_KEY}`).update(k).digest("hex");

// The global FreeTSA pace (1 request per 1 s window), shared by every instance through the same
// Postgres table; the memory insurance limiter keeps pacing per instance if Postgres is down.
let tsaPaceLimiter: RateLimiterAbstract | undefined;
export function freeTsaPaceLimiter(): RateLimiterAbstract {
  tsaPaceLimiter ??= postgresFactory({ keyPrefix: "tsa_pace", points: 1, duration: 1 });
  return tsaPaceLimiter;
}

let prod: Guarded | undefined;

/** The production guard (Postgres-backed). */
const prodGuard = () => (prod ??= createGuard(postgresFactory, { hashKey: hmacKey }));
export const guarded: Guarded = Object.assign(
  ((sessionId, ip, kind, run) => prodGuard()(sessionId, ip, kind, run)) as Guarded,
  { pre: (ip: string) => prodGuard().pre(ip) },
);
