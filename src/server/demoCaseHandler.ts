import "server-only";
// POST /api/demo-case: a demo case row whose is_demo flag the server sets (a client insert cannot: migration
// 0004). Order: per-IP pre-auth charge (429) -> session (401) -> reserve limiter points (429) -> capped body read (413) -> strict zod body
// (400) -> insert with the service role, owner = the caller's uid (500 generic on failure, not refunded: the insert
// ran). A limiter store failure is 503.
// Nothing from the request is logged: only status and latency.
import { z } from "zod";
import { clientIp } from "./clientIp";
import type { Guarded } from "./limits";
import { tooMany } from "./tooMany";
import { BodyTooLargeError, readBodyCapped } from "./readBody";
import type { SessionContext } from "./session";

export const DEMO_MAX_BODY_BYTES = 1024;

export type DemoCaseDeps = {
  getCaseOwnerForSession: () => Promise<SessionContext | null>;
  guarded: Guarded;
  /** Inserts the cases row with is_demo = true for `owner`; returns its id. */
  createDemoCase: (owner: string, country: "in" | "id") => Promise<string>;
  log?: (line: Record<string, unknown>) => void;
};

const DemoRequest = z.strictObject({ country: z.enum(["in", "id"]) });

const defaultLog = (line: Record<string, unknown>) => console.info(JSON.stringify({ route: "demo-case", ...line }));

const MESSAGES: Record<number, string> = {
  400: "That request could not be processed",
  401: "Session required",
  413: "Request too large",
  500: "Something went wrong, try again",
  503: "Service busy, try again",
};
const fail = (status: number) => Response.json({ error: MESSAGES[status] }, { status, headers: { "cache-control": "no-store" } });

export function createDemoCaseHandler(deps: DemoCaseDeps) {
  const log = deps.log ?? defaultLog;
  return async function POST(req: Request): Promise<Response> {
    const t0 = Date.now();
    const done = (res: Response) => {
      log({ status: res.status, ms: Date.now() - t0 });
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
    const owner = session.userId;

    try {
      const out = await deps.guarded(owner, clientIp(req), "demo", async ({ refund }) => {
        const refuse = async (status: number) => {
          await refund();
          return fail(status);
        };
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return refuse(400);
        let text: string;
        try {
          text = await readBodyCapped(req, DEMO_MAX_BODY_BYTES);
        } catch (e) {
          return refuse(e instanceof BodyTooLargeError ? 413 : 400);
        }
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          return refuse(400);
        }
        const parsed = DemoRequest.safeParse(json);
        if (!parsed.success) return refuse(400);
        try {
          const id = await deps.createDemoCase(owner, parsed.data.country);
          return Response.json({ id }, { headers: { "cache-control": "no-store" } });
        } catch {
          return fail(500); // the insert ran: the attempt counts (no refund), as in /api/case (gate 2, L-N4)
        }
      });
      if ("error" in out) return done(tooMany(out.retryAfter));
      return done(out.result);
    } catch {
      return done(fail(503)); // limiter store failure, like /api/case, extract and seal
    }
  };
}
