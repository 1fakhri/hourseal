import "server-only";
// POST /api/extract: tokenized chat + receipt fields in, structured extraction out.
// Order: per-IP pre-auth charge (429) -> session (401) -> reserve limiter points (429) -> capped body read (413) -> parse and
// validate (400) -> raw-identifier guard on every string (400) -> chat senders must be tokens (400)
// -> receipt identifier fields that are not tokens are dropped (listed in droppedFields) ->
// ownership (403) -> providers.
// Refusals before the provider call are refunded; once a provider ran, the attempt counts.
// Responses never echo the input; logs carry only status, provider, model and latency.
import { assertNoRawIdentifiers } from "@/lib/privacy/tokenize";
import { runExtraction, type AttemptLog, type Provider } from "@/lib/ai/extract";
import { parseChatLines } from "@/lib/ai/prompt";
import { ExtractionRequest, RECEIPT_KEYS, TOKEN_SRC, type ExtractionInput, type ReceiptKey } from "@/lib/ai/schema";
import { clientIp } from "./clientIp";
import type { Guarded, SlowDown } from "./limits";
import { tooMany } from "./tooMany";
import { BodyTooLargeError, MAX_BODY_BYTES, readBodyCapped } from "./readBody";
import type { SessionContext } from "./session";

export type ExtractDeps = {
  getCaseOwnerForSession: () => Promise<SessionContext | null>;
  guarded: Guarded;
  providers: () => Provider[];
  log?: (line: Record<string, unknown>) => void;
};

const defaultLog = (line: Record<string, unknown>) => console.info(JSON.stringify({ route: "extract", ...line }));

function reply(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

const MESSAGES: Record<number, string> = {
  400: "That request could not be processed",
  401: "Session required",
  403: "Not allowed",
  413: "Request too large",
  500: "Something went wrong, try again",
  503: "Service busy, try again",
};
const fail = (status: number) => reply(status, { error: MESSAGES[status] });

/** Guards both the value as sent and its well-formed copy; throws without echoing anything. */
function guardText(s: string): string {
  const wf = s.toWellFormed();
  assertNoRawIdentifiers(s);
  assertNoRawIdentifiers(wf);
  return wf;
}

const TOKEN_RE = new RegExp(`^${TOKEN_SRC}$`);
const IDENTIFIER_FIELDS = ["payee", "payer", "account", "ref", "payeeName", "payerName", "payerAccount"] as const;
const HEADER_START = /^m\d{1,6} \| /;

/**
 * The chat must be tokenized: it starts with a message header (leading blank space aside; no text
 * outside a message id), every non-system sender is a token, and a victimSender is a token.
 */
function chatIsTokenized(chat: string, victimSender: string | undefined): boolean {
  if (victimSender !== undefined && !TOKEN_RE.test(victimSender)) return false;
  if (chat.trim() === "") return true;
  if (!HEADER_START.test(chat.trimStart())) return false;
  return parseChatLines(chat).every((l) => l.system || TOKEN_RE.test(l.sender));
}

/**
 * Receipt identifier fields that are not a token (a short alphanumeric ref like "TXN8F3K2", a
 * plain name) are not sent to the AI; their keys are returned so the UI can say so.
 */
function dropNonTokenFields(receipt: ExtractionInput["receipt"]): ReceiptKey[] {
  const dropped: ReceiptKey[] = [];
  for (const k of IDENTIFIER_FIELDS) {
    const v = receipt[k]?.trim();
    if (v && !TOKEN_RE.test(v)) {
      delete receipt[k];
      dropped.push(k);
    } else if (v !== undefined) {
      receipt[k] = v;
    }
  }
  return dropped;
}

export function createExtractHandler(deps: ExtractDeps) {
  const log = deps.log ?? defaultLog;

  return async function POST(req: Request): Promise<Response> {
    const t0 = Date.now();
    let provider: string | undefined;
    let model: string | undefined;
    const done = (res: Response) => {
      log({ status: res.status, provider, model, ms: Date.now() - t0 });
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
      out = await deps.guarded(session.userId, clientIp(req), "extract", async ({ refund }) => {
        const refuse = async (status: number) => {
          await refund();
          return fail(status);
        };

        if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return refuse(400);
        let text: string;
        try {
          text = await readBodyCapped(req, MAX_BODY_BYTES);
        } catch (e) {
          return refuse(e instanceof BodyTooLargeError ? 413 : 400);
        }
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          return refuse(400);
        }
        const parsed = ExtractionRequest.safeParse(json);
        if (!parsed.success) return refuse(400);
        const body = parsed.data;

        let input: ExtractionInput;
        try {
          const receipt: ExtractionInput["receipt"] = {};
          for (const k of RECEIPT_KEYS) {
            const v = body.receipt[k];
            if (v !== undefined) receipt[k] = guardText(v);
          }
          input = {
            country: body.country,
            chat: guardText(body.chat),
            receipt,
            ...(body.victimSender !== undefined ? { victimSender: guardText(body.victimSender) } : {}),
          };
        } catch {
          return refuse(400);
        }
        if (!chatIsTokenized(input.chat, input.victimSender)) return refuse(400);
        // a chat is read only with the victim the user chose (S2b item 3): the rules never guess who the victim is, and
        // the device asks "Who are you in this chat?" before it sends one
        if (input.chat.trim() !== "" && !input.victimSender) return refuse(400);
        const droppedFields = dropNonTokenFields(input.receipt);
        // nothing left to extract from: refuse before any model call
        if (input.chat.trim() === "" && !Object.values(input.receipt).some((v) => v && v.trim() !== "")) return refuse(400);

        let owned: { country: "in" | "id" | null } | null;
        try {
          owned = await session.ownedCase(body.caseId);
        } catch {
          return refuse(503);
        }
        if (!owned) return refuse(403);
        if (owned.country && owned.country !== body.country) return refuse(400);

        // From here the model runs: no refund, whatever the outcome.
        try {
          const r = await runExtraction(input, deps.providers(), {
            log: (l: AttemptLog) => log({ attempt: true, ...l }),
          });
          provider = r.result.provider;
          model = r.model;
          return reply(200, { ...r.result, droppedFields });
        } catch {
          return fail(500);
        }
      });
    } catch {
      return done(fail(503));
    }

    if ("error" in out) return done(tooMany(out.retryAfter));
    return done(out.result);
  };
}
