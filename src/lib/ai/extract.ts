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
import { MAX_RULE_PAYMENTS, type ExtractionInput, type ExtractionResult, type ModelOutput } from "./schema";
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

// timeoutMs is also the deadline Gemini is given (gemini.ts: the SDK sends it as X-Server-Timeout, and Gemini answers 504
// DEADLINE_EXCEEDED up to 1.7 s before it: 8.3 s under 10 s, 14.0 s under 15 s). U6 item 1, fix round 1, from the runs
// observed on 2026-12-10: healthy answers took 3.2 to 6.2 s locally and up to 8.6 s end to end on production; no model
// answered after that (one that hung at 9 s under 10 s hung at 14 s under 15 s), so a longer deadline only delays the
// next model. 12 s = the slowest healthy answer plus Gemini's early cut plus a little margin. What served India was the
// order (env.ts: the fastest model second, as the hedge partner).
// Worst case: a last provider starts just before budgetMs and runs to timeoutMs, 32 s, inside the route's 40 s.
export const DEFAULTS = { timeoutMs: 12_000, hedgeMs: 6_000, budgetMs: 20_000 } as const;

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
const msgIds = (p: Payment) => p.sourceIds.filter((i) => /^m\d+$/.test(i));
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
    // the model's payments pass as reported: the review builds the payment rows rules first from rulePayments (H-1)
    const value = mergeRuleSuspects(sanitizeModelOutput(winner.value), rules);
    // a scam type the rules would not pick is the model's word alone: the victim checks it before it reaches a letter
    const review = value.scamType !== rules.scamType ? { scamTypeReview: true as const } : {};
    // the rules' chat payments travel with the result: each is the only source of its own payment row in the review
    // (composePayments, security review gate 2, H-1); a model's output cannot carry or change them
    // always set on a model's result, [] when the rules found none: its absence never reads as "no model path"
    // up to MAX_RULE_PAYMENTS of them (server-computed, not model output); past that the Check screen says so (S2b)
    const rulePayments = rules.payments.filter((p) => msgIds(p).length > 0).slice(0, MAX_RULE_PAYMENTS);
    const over = rules.rulePaymentsOver ? { rulePaymentsOver: true as const } : {};
    return { result: { provider: winner.p.name, ...value, ...review, rulePayments, ...over }, model: winner.p.model };
  }

  const t0 = Date.now();
  // the rules timeline quotes the chat: links and contact details in it are filtered too
  const { provider: _p, ...out } = rules;
  void _p;
  const result: ExtractionResult = { provider: "rules", ...sanitizeModelOutput(out, "quote") };
  log({ provider: "rules", model: "rules", outcome: "ok", ms: Date.now() - t0 });
  return { result, model: "rules" };
}
