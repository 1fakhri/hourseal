// Output checks for every provider.
//  1. JSON, then the top level (scamType, tactic, narrative, three arrays): a failure here rejects
//     the output and the next provider is tried.
//  2. Per-entry salvage: each timeline / payment / suspect entry is validated on its own (schema,
//     known tokens, known source ids) and dropped when bad; a payment only loses a bad optional
//     field. The suspect kind is derived from the token prefix, never taken from the model.
//  3. Victim-owned details (roles.ts suspectPolicy): a suspect entry or payment destination naming
//     an excluded token (receipt payer, confirmed victimSender, "my account [ACC-1]" from the
//     victim) is dropped on its own; a token first introduced by the victim's messages is kept and
//     marked needsReview. Never a whole-output rejection: a missed suspect is worse than an extra.
//  4. Every output string passes assertNoRawIdentifiers (amounts in their currency form), else
//     the output is rejected.
import { z } from "zod";
import { assertNoRawIdentifiers } from "@/lib/privacy/tokenize";
import { TOKENISH_SRC } from "@/lib/privacy/tokens";
import { parseChatLines } from "./prompt";
import { kindOf, suspectPolicy, type ForcedSuspect } from "./roles";
import {
  ACTORS,
  CURRENCIES,
  MAX_MODEL_TIMELINE,
  ModelOutput,
  RECEIPT_KEYS,
  SCAM_TYPES,
  SUSPECT_KINDS,
  TOKEN_SRC,
  type ExtractionInput,
} from "./schema";

export type RefContext = {
  tokens: Set<string>;
  sourceIds: Set<string>;
  exclude: Set<string>;
  review: Set<string>;
  caseLike?: Set<string>;
  forced?: ForcedSuspect[];
};

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
const TOKEN_RE = new RegExp(`^${TOKEN_SRC}$`);
// Anything token-shaped, including kinds we never emit ("[FOO-1]") and long counters.
const TOKENISH_G = new RegExp(TOKENISH_SRC, "g");

export function referenceContext(input: ExtractionInput): RefContext {
  const tokens = new Set<string>();
  const add = (s: string) => {
    for (const m of s.matchAll(TOKEN_G)) tokens.add(m[0]);
  };
  add(input.chat);
  const lines = parseChatLines(input.chat);
  const sourceIds = new Set(lines.map((l) => l.id));
  for (const k of RECEIPT_KEYS) {
    const v = input.receipt[k];
    if (v && v.trim()) {
      add(v);
      sourceIds.add(`receipt.${k}`);
    }
  }
  const { exclude, review, caseLike, forced } = suspectPolicy(lines, input);
  return { tokens, sourceIds, exclude, review, caseLike, forced };
}

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
}

const knownTokens = (v: unknown, ctx: RefContext) =>
  strings(v).every((s) => [...s.matchAll(TOKENISH_G)].every((m) => ctx.tokens.has(m[0])));

export type Rejection = "invalid_json" | "schema" | "unknown_token" | "unknown_source" | "raw_identifier";

/** null when every token and source id in `out` exists in the input (used for rules output in tests). */
export function checkReferences(out: ModelOutput, ctx: Pick<RefContext, "tokens" | "sourceIds">): Rejection | null {
  for (const s of strings(out)) {
    for (const m of s.matchAll(TOKENISH_G)) if (!ctx.tokens.has(m[0])) return "unknown_token";
  }
  const ids = [...out.timeline, ...out.payments, ...out.suspects].flatMap((x) => x.sourceIds);
  for (const id of ids) if (!ctx.sourceIds.has(id)) return "unknown_source";
  return null;
}

// ---- times ----

const ISO_RE =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** "2026-11-20T21:41:00.000Z" -> "2026-11-20T21:41:00+00:00"; null when not an ISO date/time. */
export function normalizeIso(s: string): string | null {
  const m = ISO_RE.exec(s.trim());
  if (!m) return null;
  const [, date, hm, sec, off] = m;
  if (!hm) return date;
  const zone = !off ? "" : off === "Z" ? "+00:00" : off.includes(":") ? off : `${off.slice(0, 3)}:${off.slice(3)}`;
  return `${date}T${hm}${sec ? `:${sec}` : ""}${zone}`;
}

// ---- entry schemas (top-level strings checked separately) ----

const Top = z.object({
  scamType: z.enum(SCAM_TYPES),
  tactic: z.string().trim().min(1).max(400),
  narrative: z.string().trim().min(1).max(3000),
  timeline: z.array(z.unknown()),
  payments: z.array(z.unknown()),
  suspects: z.array(z.unknown()),
});
const SourceIds = z.array(z.string().max(40)).min(1).max(20);
const TimelineEntry = z.object({
  at: z.string().max(40),
  actor: z.enum(ACTORS),
  summary: z.string().trim().min(1).max(400),
  sourceIds: SourceIds,
});
const PaymentCore = z.object({
  amount: z.string().regex(/^\d{1,13}(?:\.\d{1,2})?$/),
  currency: z.enum(CURRENCIES),
  sourceIds: SourceIds,
});
const SuspectEntry = z.object({ token: z.string().regex(TOKEN_RE), sourceIds: SourceIds });

type Timeline = ModelOutput["timeline"][number];
type Payment = ModelOutput["payments"][number];
type Suspect = ModelOutput["suspects"][number];

const sourcesKnown = (ids: string[], ctx: RefContext) => ids.every((id) => ctx.sourceIds.has(id));
const tokenOk = (t: unknown, ctx: RefContext, kinds: string[]): t is string =>
  typeof t === "string" && TOKEN_RE.test(t) && ctx.tokens.has(t) && kinds.includes(kindOf(t));

function salvageTimeline(raw: unknown[], ctx: RefContext): Timeline[] {
  const out: Timeline[] = [];
  for (const item of raw) {
    const p = TimelineEntry.safeParse(item);
    if (!p.success || !sourcesKnown(p.data.sourceIds, ctx) || !knownTokens(p.data, ctx)) continue;
    const at = normalizeIso(p.data.at);
    if (!at) continue;
    out.push({ ...p.data, at });
    if (out.length >= MAX_MODEL_TIMELINE) break;
  }
  return out;
}

function salvagePayments(raw: unknown[], ctx: RefContext): Payment[] {
  const out: Payment[] = [];
  for (const item of raw) {
    const p = PaymentCore.safeParse(item);
    if (!p.success || !sourcesKnown(p.data.sourceIds, ctx)) continue;
    const o = item as Record<string, unknown>;
    const pay: Payment = { ...p.data };
    const at = typeof o.at === "string" ? normalizeIso(o.at) : null;
    if (at) pay.at = at;
    if (tokenOk(o.toToken, ctx, ["UPI", "ACC", "PH"]) && !ctx.exclude.has(o.toToken)) pay.toToken = o.toToken;
    if (tokenOk(o.refToken, ctx, ["UTR", "ACC"])) pay.refToken = o.refToken;
    out.push(pay);
    if (out.length >= 20) break;
  }
  return out;
}

function salvageSuspects(raw: unknown[], ctx: RefContext): Suspect[] {
  const byToken = new Map<string, Suspect>();
  for (const item of raw) {
    const p = SuspectEntry.safeParse(item);
    if (!p.success || !ctx.tokens.has(p.data.token) || !sourcesKnown(p.data.sourceIds, ctx)) continue;
    const kind = kindOf(p.data.token);
    if (!(SUSPECT_KINDS as readonly string[]).includes(kind) || ctx.exclude.has(p.data.token)) continue;
    const prev = byToken.get(p.data.token);
    if (prev) prev.sourceIds = [...new Set([...prev.sourceIds, ...p.data.sourceIds])].slice(0, 20);
    else
      byToken.set(p.data.token, {
        token: p.data.token,
        kind: kind as Suspect["kind"],
        sourceIds: p.data.sourceIds,
        ...(ctx.review.has(p.data.token) || kind === "CASE" ? { needsReview: true as const } : {}),
        ...(kind === "CASE" || ctx.caseLike?.has(p.data.token) ? { caseLike: true as const } : {}),
      });
    if (byToken.size >= 30) break;
  }
  // case-like numbers on the scammer's side that the model left out (it is told they are never suspects): listed for
  // the user to decide, first, so a model talked into 30 decoys cannot push them out
  const forced: Suspect[] = (ctx.forced ?? [])
    .filter((f) => !byToken.has(f.token))
    .map((f) => ({ token: f.token, kind: f.kind, sourceIds: f.sourceIds, needsReview: true as const, ...(f.caseLike ? { caseLike: true as const } : {}) }));
  return [...forced, ...byToken.values()].slice(0, 30);
}

/** The amount as a currency string ("Rp 2.500.000,00"), so the guard's currency exemption applies. */
function amountForGuard(p: Payment): string {
  const [int, frac] = p.amount.split(".");
  const sep = p.currency === "IDR" ? "." : ",";
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const dec = frac ? (p.currency === "IDR" ? "," : ".") + frac.padEnd(2, "0") : "";
  return `${p.currency === "IDR" ? "Rp" : "Rs"} ${grouped}${dec}`;
}

function hasRawIdentifier(out: ModelOutput): boolean {
  const { payments, ...rest } = out;
  const texts = [
    ...strings(rest),
    ...payments.flatMap((p) => {
      const { amount: _a, ...others } = p;
      void _a;
      return [amountForGuard(p), ...strings(others)];
    }),
  ];
  for (const s of texts) {
    try {
      assertNoRawIdentifiers(s);
    } catch {
      return true;
    }
  }
  return false;
}

export type ParseResult =
  | { ok: true; value: ModelOutput; dropped: string }
  | { ok: false; reason: Rejection; detail?: string };

export function parseModelOutput(text: string, ctx: RefContext): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  const top = Top.safeParse(json);
  if (!top.success) {
    // Paths and issue codes only (schema keys and array indices): never a value from the output.
    const i = top.error.issues[0];
    return { ok: false, reason: "schema", detail: `${i?.path.map(String).join(".") ?? ""}:${i?.code ?? ""}` };
  }
  const t = top.data;
  if (!knownTokens([t.tactic, t.narrative], ctx)) return { ok: false, reason: "unknown_token" };

  const value = ModelOutput.parse({
    scamType: t.scamType,
    tactic: t.tactic,
    narrative: t.narrative,
    timeline: salvageTimeline(t.timeline, ctx),
    payments: salvagePayments(t.payments, ctx),
    suspects: salvageSuspects(t.suspects, ctx),
  });
  if (hasRawIdentifier(value)) return { ok: false, reason: "raw_identifier" };

  // Counts only (e.g. "timeline:1,suspects:2"); entries beyond the 15-event cap are not counted.
  const lost = (name: string, raw: number, kept: number, cap = Infinity) => {
    const n = Math.min(raw, cap) - kept;
    return n > 0 ? [`${name}:${n}`] : [];
  };
  const dropped = [
    ...lost("timeline", t.timeline.length, value.timeline.length, MAX_MODEL_TIMELINE),
    ...lost("payments", t.payments.length, value.payments.length),
    ...lost("suspects", t.suspects.length, value.suspects.length),
  ].join(",");
  return { ok: true, value, dropped };
}
