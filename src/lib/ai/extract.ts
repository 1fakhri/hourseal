// Provider fallback with hedging: AI providers are tried in order (Gemini models from GEMINI_MODELS,
// then Groq when a key is set). If the running one hasn't answered after `hedgeMs`, the next one
// starts in parallel (at most two at a time); the first valid answer wins and the others are
// aborted. A provider that fails (error, timeout, invalid JSON, schema, unknown reference, steering,
// raw identifier) starts the next one at once. Deterministic rules come last.
// Logs carry no request text and no model output.
import { buildPrompt, type Prompt } from "./prompt";
import { rulesExtract } from "./rules";
import type { ExtractionInput, ExtractionResult, ModelOutput } from "./schema";
import { parseModelOutput, referenceContext } from "./validate";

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

  if (winner) return { result: { provider: winner.p.name, ...winner.value }, model: winner.p.model };

  const t0 = Date.now();
  const result = rulesExtract(input);
  log({ provider: "rules", model: "rules", outcome: "ok", ms: Date.now() - t0 });
  return { result, model: "rules" };
}
