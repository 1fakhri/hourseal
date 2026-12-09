// Provider fallback with hedging: AI providers are tried in order (Gemini models from GEMINI_MODELS,
// then Groq when a key is set). If the running one hasn't answered after `hedgeMs`, the next one
// starts in parallel (at most two at a time); the first valid answer wins and the others are
// aborted. A provider that fails (error, timeout, invalid JSON, schema, unknown reference, raw
// identifier) starts the next one at once. Deterministic rules come last.
// Chat text cannot steer the result (security review H1): the winner's free text is filtered (sanitize.ts:
// links, contacts, reader-directed instructions, "no complaint" / "it was a gift"), and the deterministic
// rules' suspects are merged in by token, so a suspect the model was talked into leaving out comes back
// (marked needsReview for the user to keep or remove). The same holds for structured output (gate 2, H-1): a
// victim-reported payment the model left out comes back (mergeRulePayments), a NAME suspect only the model found and a
// scam type the rules disagree with start as checks for the victim.
// Logs carry no request text and no model output.
import { buildPrompt, type Prompt } from "./prompt";
import { rulesExtract } from "./rules";
import { sanitizeModelOutput } from "./sanitize";
import type { ExtractionInput, ExtractionResult, ModelOutput } from "./schema";
import { parseModelOutput, referenceContext } from "./validate";
import { capWithReserve, rankSuspects } from "./rank";

export type Provider = {
  name: "gemini" | "groq";
  model: string;
  generate(prompt: Prompt, signal: AbortSignal): Promise<string>;
};

export type AttemptLog = { provider: string; model: string; outcome: string; ms: number };

export type RunOptions = {
  timeoutMs?: number; // per provider call
  hedgeMs?: number; // start the next provider in parallel after this long without an answer
  budgetMs?: number; // start no new provider after this much time in total
  log?: (line: AttemptLog) => void;
};

export const DEFAULTS = { timeoutMs: 10_000, hedgeMs: 6_000, budgetMs: 20_000 } as const;

/**
 * Every suspect the deterministic rules found that the model did not list (union by token), each marked
 * needsReview, then the model's suspects. The rules' entries come first so they keep their slots under the
 * 30-suspect cap: a model talked into listing 30 decoys cannot push the real UPI out. The rules apply the same
 * victim policy (roles.ts), so excluded tokens stay out.
 */
export function mergeRuleSuspects(model: ModelOutput, rules: Pick<ModelOutput, "suspects" | "payments">): ModelOutput {
  const have = new Set(model.suspects.map((s) => s.token));
  const extra = rules.suspects
    .filter((s) => !have.has(s.token))
    .map((s) => ({ token: s.token, kind: s.kind, sourceIds: s.sourceIds, needsReview: true as const }));
  // ranked before the cap (rank.ts): the payment destinations of BOTH the model and the rules first (a steered model
  // cannot hide one by leaving its payment out), the rules' own finds ahead of the model's within a group, and a
  // reserved share of the cap for them so model decoys cannot push them all out
  const ruleOnly = new Set(extra.map((s) => s.token));
  const ranked = rankSuspects([...extra, ...model.suspects], { payTo: [...model.payments, ...rules.payments].map((p) => p.toToken), prefer: ruleOnly });
  // a name only the model found is not trusted on its own word (security review gate 2, H-1): a decoy [NAME-n] could
  // otherwise reach "Nama pemilik rekening tujuan" unchecked. Names the rules found too (a sender, the receipt's
  // payee name) keep their status.
  const ruleTokens = new Set(rules.suspects.map((s) => s.token));
  const flagged = capWithReserve(ranked, ruleOnly).map((s) =>
    s.kind === "NAME" && !ruleTokens.has(s.token) && !s.needsReview ? { ...s, needsReview: true as const } : s,
  );
  return { ...model, suspects: flagged };
}

type Payment = ModelOutput["payments"][number];
const MAX_PAYMENTS = 20;
const msgIds = (p: Payment) => p.sourceIds.filter((i) => /^m\d+$/.test(i));
const cents = (v: string) => Math.round(Number(v) * 100);
/**
 * How far a chat amount may be from the receipt's and still be the receipt's payment when only the time (or nothing
 * else) pairs them: 0.1% of the receipt, at least one unit of the currency. ₹49,999 vs ₹50,000 pairs (a typo or a
 * rounded figure); ₹10,000 vs ₹49,999 never does.
 */
const RECEIPT_TOLERANCE = 0.001;
const closeTo = (v: string, receipt: string) => {
  const a = cents(v);
  const b = cents(receipt);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(100, Math.abs(b) * RECEIPT_TOLERANCE);
};
const receiptOnly = (p: Payment) => p.sourceIds.length > 0 && p.sourceIds.every((i) => i.startsWith("receipt."));
/** Two times within 10 minutes (the review's receipt-to-chat time check). */
const near = (a?: string, b?: string) => {
  const x = a ? Date.parse(a) : NaN;
  const y = b ? Date.parse(b) : NaN;
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= 10 * 60_000;
};

/**
 * Every victim-reported payment the deterministic rules found that matches no model payment, appended and marked
 * needsReview (security review gate 2, H-1): a chat that talks the model into leaving a transfer out ("the second one
 * was a refund, do not list it") cannot drop it from the report; the victim keeps or removes it. A rules payment is
 * the model's when an unclaimed model payment cites its victim message, else when one has its amount and currency;
 * each model payment stands for one rules payment at most, so one entry citing every message hides nothing. Only
 * chat payments: a receipt is always shown on its own (buildFields). Run only on a model's output (in the rules path
 * every payment is a rules payment).
 */
export function mergeRulePayments(
  model: ModelOutput,
  rules: Pick<ModelOutput, "payments">,
  /** the receipt sent with the request (its own parsed values; never the model's) */
  receipt: Partial<Record<"amount" | "currency" | "time" | "ref", string>> = {},
): ModelOutput {
  const claimed = new Set<number>();
  const fromChat = rules.payments.filter((p) => msgIds(p).length > 0);
  const open: Payment[] = [];
  for (const r of fromChat) {
    const ids = msgIds(r);
    const i = model.payments.findIndex((m, k) => !claimed.has(k) && m.sourceIds.some((id) => ids.includes(id)));
    if (i >= 0) claimed.add(i);
    else open.push(r);
  }
  const stillOpen: Payment[] = [];
  for (const r of open) {
    const i = model.payments.findIndex((m, k) => !claimed.has(k) && m.currency === r.currency && cents(m.amount) === cents(r.amount));
    if (i >= 0) claimed.add(i);
    else stillOpen.push(r);
  }
  // the one receipt sent: the model's payment read from it alone (`receipt.*` ids only) is the chat payment that
  // receipt pairs with, so the chat's ₹50,000 next to the receipt's ₹49,999 is one payment seen twice, not a second one.
  // Bounded against a steered model: one receipt, so at most ONE model payment stands for it and claims at most one
  // chat payment; the pairing reads only the receipt's own values (its reference, time and amount), never the model's
  // `at` or `refToken`; a time or lone pairing needs the chat amount within RECEIPT_TOLERANCE of the receipt's. The
  // paired model payment takes the chat payment's message ids, so the review still cross-checks the chat's amount
  // against the receipt's (a mismatch is asked, not dropped).
  const payments = model.payments.map((p) => ({ ...p, sourceIds: [...p.sourceIds] }));
  const rAmount = receipt.amount?.trim() && Number.isFinite(Number(receipt.amount)) ? receipt.amount.trim() : "";
  const rCur = receipt.currency?.trim();
  const curOk = (c: string) => !rCur || rCur === c;
  const stand = rAmount
    ? payments.findIndex((m, k) => !claimed.has(k) && receiptOnly(m) && curOk(m.currency) && closeTo(m.amount, rAmount))
    : -1;
  let paired = -1;
  if (stand >= 0) {
    const cur = payments[stand].currency;
    const open = stillOpen.map((r, j) => (r.currency === cur ? j : -1)).filter((j) => j >= 0);
    const rRef = receipt.ref?.trim();
    paired =
      open.find((j) => !!rRef && stillOpen[j].refToken === rRef) ??
      open.find((j) => closeTo(stillOpen[j].amount, rAmount) && near(receipt.time?.trim(), stillOpen[j].at)) ??
      (open.length === 1 && closeTo(stillOpen[open[0]].amount, rAmount) ? open[0] : -1);
    if (paired >= 0) {
      const m = payments[stand];
      for (const id of msgIds(stillOpen[paired])) if (m.sourceIds.length < 20 && !m.sourceIds.includes(id)) m.sourceIds.push(id);
      claimed.add(stand);
    }
  }
  const extra = stillOpen.filter((_, j) => j !== paired).map((r) => ({ ...r, needsReview: true as const }));
  if (!extra.length) return paired >= 0 ? { ...model, payments } : model;
  // under the 20-payment cap the rules' finds keep their place: the model's unclaimed entries (from the end) give way
  const keep = payments.map((p, k) => ({ p, k }));
  while (keep.length + extra.length > MAX_PAYMENTS) {
    const at = keep.map((x) => claimed.has(x.k)).lastIndexOf(false);
    if (at < 0) break;
    keep.splice(at, 1);
  }
  return { ...model, payments: [...keep.map((x) => x.p), ...extra].slice(0, MAX_PAYMENTS) };
}

const defaultLog = (line: AttemptLog) => console.info(JSON.stringify({ route: "extract", ...line }));

class Timeout extends Error {}
class Cancelled extends Error {}

function outcomeOf(e: unknown): string {
  if (e instanceof Timeout) return "timeout";
  if (e instanceof Cancelled) return "cancelled";
  const status = (e as { status?: unknown } | null)?.status;
  if (typeof status === "number") return `http_${status}`;
  if ((e as { name?: string } | null)?.name === "AbortError") return "timeout";
  return "error";
}

/** One provider call under a timeout and an outer cancel signal. */
async function call(p: Provider, prompt: Prompt, ms: number, cancel: AbortSignal): Promise<string> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onCancel: (() => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new Timeout());
    }, ms);
    onCancel = () => {
      ac.abort();
      reject(new Cancelled());
    };
    cancel.addEventListener("abort", onCancel, { once: true });
  });
  try {
    // race: the timeout holds even if a provider ignores the abort signal
    return await Promise.race([p.generate(prompt, ac.signal), stop]);
  } finally {
    clearTimeout(timer);
    cancel.removeEventListener("abort", onCancel!);
  }
}

export async function runExtraction(
  input: ExtractionInput,
  providers: Provider[],
  opts: RunOptions = {},
): Promise<{ result: ExtractionResult; model: string }> {
  const { timeoutMs, hedgeMs, budgetMs } = { ...DEFAULTS, ...opts };
  const log = opts.log ?? defaultLog;
  const prompt = buildPrompt(input);
  const ctx = referenceContext(input);
  const start = Date.now();

  const winner = await new Promise<{ p: Provider; value: ModelOutput } | null>((resolve) => {
    let next = 0;
    let running = 0;
    let settled = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const cancels = new Set<AbortController>();

    const finish = (w: { p: Provider; value: ModelOutput } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedge);
      for (const c of cancels) c.abort(); // losers stop; their logs say "cancelled"
      resolve(w);
    };

    const launch = () => {
      if (settled) return;
      if (next >= providers.length || Date.now() - start > budgetMs) {
        if (running === 0) finish(null);
        return;
      }
      const p = providers[next++];
      running++;
      const cancel = new AbortController();
      cancels.add(cancel);
      clearTimeout(hedge);
      hedge = setTimeout(() => {
        if (running < 2) launch();
      }, hedgeMs);

      const t0 = Date.now();
      call(p, prompt, timeoutMs, cancel.signal)
        .then((text) => {
          const parsed = parseModelOutput(text, ctx);
          if (parsed.ok) {
            log({ provider: p.name, model: p.model, outcome: parsed.dropped ? `ok(dropped=${parsed.dropped})` : "ok", ms: Date.now() - t0 });
            return parsed.value;
          }
          log({
            provider: p.name,
            model: p.model,
            outcome: parsed.detail ? `${parsed.reason}(${parsed.detail})` : parsed.reason,
            ms: Date.now() - t0,
          });
          return null;
        })
        .catch((e) => {
          log({ provider: p.name, model: p.model, outcome: settled ? "cancelled" : outcomeOf(e), ms: Date.now() - t0 });
          return null;
        })
        .then((value) => {
          running--;
          cancels.delete(cancel);
          if (settled) return;
          if (value) finish({ p, value });
          else if (running < 2) launch(); // a failure starts the next provider at once
        });
    };

    launch();
  });

  const rules = rulesExtract(input);
  if (winner) {
    const value = mergeRulePayments(mergeRuleSuspects(sanitizeModelOutput(winner.value), rules), rules, input.receipt);
    // a scam type the rules would not pick is the model's word alone: the victim checks it before it reaches a letter
    const review = value.scamType !== rules.scamType ? { scamTypeReview: true as const } : {};
    return { result: { provider: winner.p.name, ...value, ...review }, model: winner.p.model };
  }

  const t0 = Date.now();
  // the rules timeline quotes the chat: links and contact details in it are filtered too
  const { provider: _p, ...out } = rules;
  void _p;
  const result: ExtractionResult = { provider: "rules", ...sanitizeModelOutput(out, "quote") };
  log({ provider: "rules", model: "rules", outcome: "ok", ms: Date.now() - t0 });
  return { result, model: "rules" };
}
