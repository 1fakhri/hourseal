import "server-only";
// POST /api/seal: a manifest (hashes only) in, an RFC 3161 time-stamp and a public verify slug out.
// Order: per-IP pre-auth charge (429) -> session (401) -> reserve limiter points (429) -> capped body read, 16 KB (413) -> parse
// and validate the manifest strictly (400) -> recompute the canonical SHA-256 and compare (400)
// -> manifest.caseId must equal caseId (400) -> ownership (403) -> playbook must match the case
// country (400) -> version must be the server's next version and prevPackId the latest pack (409,
// with the expected values so the client rebuilds) -> TSA (FreeTSA, then DigiCert; 503 when none
// answers with a valid token) -> insert with the service role (409 on a concurrent seal).
// Refusals before the TSA call are refunded; once a TSA was asked, the attempt counts.
// Nothing from the request is logged: only status, TSA host, outcome and latency.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ManifestSchema, manifestSha256, type Manifest } from "@/lib/pack/manifest";
import { bytesToBase64 } from "@/lib/tsa/bytes";
import { clientIp } from "./clientIp";
import type { Guarded, SlowDown } from "./limits";
import { tooMany } from "./tooMany";
import { BodyTooLargeError, readBodyCapped } from "./readBody";
import type { SessionContext } from "./session";
import type { Stamp, Timestamper } from "./timestamp";

export const SEAL_MAX_BODY_BYTES = 16 * 1024;

export type NewPack = {
  case_id: string;
  version: number;
  prev_pack_id: string | null;
  manifest: Manifest;
  manifest_sha256: string;
  tsr: string;
  tsa: string;
  tsa_time: string;
  public_slug: string;
};

export type PacksStore = {
  /** The case's highest-version pack, or null when it has none. */
  latest(caseId: string): Promise<{ id: string; version: number } | null>;
  insert(row: NewPack): Promise<{ id: string } | { conflict: true }>;
};

export type SealDeps = {
  getCaseOwnerForSession: () => Promise<SessionContext | null>;
  guarded: Guarded;
  packs: () => PacksStore;
  timestamp: () => Timestamper;
  newSlug?: () => string;
  log?: (line: Record<string, unknown>) => void;
};

const SealRequest = z.strictObject({
  caseId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  manifest: ManifestSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** 128 random bits, URL-safe: 22 characters of base64url. */
export const defaultSlug = () => randomBytes(16).toString("base64url");

const defaultLog = (line: Record<string, unknown>) => console.info(JSON.stringify({ route: "seal", ...line }));

function reply(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

const MESSAGES: Record<number, string> = {
  400: "That request could not be processed",
  401: "Session required",
  403: "Not allowed",
  409: "This case has a newer sealed version: refresh and seal again",
  413: "Request too large",
  500: "Something went wrong, try again",
  503: "Service busy, try again",
};
const fail = (status: number, extra: Record<string, unknown> = {}) => reply(status, { error: MESSAGES[status], ...extra });

export function createSealHandler(deps: SealDeps) {
  const log = deps.log ?? defaultLog;
  const newSlug = deps.newSlug ?? defaultSlug;

  return async function POST(req: Request): Promise<Response> {
    const t0 = Date.now();
    let tsaHost: string | undefined;
    const done = (res: Response) => {
      log({ status: res.status, tsa: tsaHost, ms: Date.now() - t0 });
      return res;
    };

    try {
      const pre = await deps.guarded.pre(clientIp(req));
      if ("error" in pre) return done(tooMany(pre.retryAfter));
    } catch {
      return done(fail(503));
    }

    let session: SessionContext | null;
    try {
      session = await deps.getCaseOwnerForSession();
    } catch {
      return done(fail(503));
    }
    if (!session) return done(fail(401));

    let out: SlowDown | { result: Response };
    try {
      out = await deps.guarded(session.userId, clientIp(req), "seal", async ({ refund }) => {
        const refuse = async (status: number, extra?: Record<string, unknown>) => {
          await refund();
          return fail(status, extra);
        };

        if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return refuse(400);
        let text: string;
        try {
          text = await readBodyCapped(req, SEAL_MAX_BODY_BYTES);
        } catch (e) {
          return refuse(e instanceof BodyTooLargeError ? 413 : 400);
        }
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          return refuse(400);
        }
        const parsed = SealRequest.safeParse(json);
        if (!parsed.success) return refuse(400);
        const { caseId, manifest, sha256 } = parsed.data;

        // The hash that gets time-stamped is ours, computed from the canonical manifest.
        const ours = await manifestSha256(manifest);
        if (ours !== sha256) return refuse(400);
        if (manifest.caseId !== caseId) return refuse(400);

        let owned: { country: "in" | "id" | null } | null;
        try {
          owned = await session.ownedCase(caseId);
        } catch {
          return refuse(503);
        }
        if (!owned) return refuse(403);
        if (owned.country && owned.country !== manifest.playbookId) return refuse(400);

        const packs = deps.packs();
        let latest: { id: string; version: number } | null;
        try {
          latest = await packs.latest(caseId);
        } catch {
          return refuse(503);
        }
        const version = (latest?.version ?? 0) + 1;
        const prevPackId = latest?.id ?? null;
        if (manifest.version !== version || manifest.prevPackId !== prevPackId) return refuse(409, { version, prevPackId });

        // From here a TSA is asked: no refund, whatever the outcome.
        let stamp: Stamp;
        try {
          stamp = await deps.timestamp()(ours);
        } catch {
          return fail(503);
        }
        tsaHost = new URL(stamp.url).host;

        const row: NewPack = {
          case_id: caseId,
          version,
          prev_pack_id: prevPackId,
          manifest,
          manifest_sha256: ours,
          tsr: bytesToBase64(stamp.tsr),
          tsa: stamp.tsa,
          tsa_time: stamp.tsaTime.toISOString(),
          public_slug: newSlug(),
        };
        let inserted: { id: string } | { conflict: true };
        try {
          inserted = await packs.insert(row);
        } catch {
          return fail(500);
        }
        if ("conflict" in inserted) return fail(409);

        return reply(200, {
          slug: row.public_slug,
          tsa: row.tsa,
          tsaTime: row.tsa_time,
          tsr: row.tsr,
          version,
          packId: inserted.id,
        });
      });
    } catch {
      return done(fail(503));
    }

    if ("error" in out) return done(tooMany(out.retryAfter));
    return done(out.result);
  };
}
