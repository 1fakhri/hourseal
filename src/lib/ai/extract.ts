// Provider fallback: each AI provider in order (Gemini models from GEMINI_MODELS, then Groq when a
// key is set), falling through on any error, timeout, invalid JSON, schema failure or unknown
// reference; deterministic rules last. Logs carry no request text and no model output.
import { buildPrompt, type Prompt } from "./prompt";
import { rulesExtract } from "./rules";
import type { ExtractionInput, ExtractionResult } from "./schema";
import { parseModelOutput, referenceContext } from "./validate";

export type Provider = {
  name: "gemini" | "groq";
  model: string;
  generate(prompt: Prompt, signal: AbortSignal): Promise<string>;
};

export type AttemptLog = { provider: string; model: string; outcome: string; ms: number };

export type RunOptions = {
  timeoutMs?: number; // per provider call
  budgetMs?: number; // stop trying providers after this much time in total
  log?: (line: AttemptLog) => void;
};

const defaultLog = (line: AttemptLog) => console.info(JSON.stringify({ route: "extract", ...line }));

class Timeout extends Error {}

function outcomeOf(e: unknown): string {
  if (e instanceof Timeout) return "timeout";
  const status = (e as { status?: unknown } | null)?.status;
  if (typeof status === "number") return `http_${status}`;
  if ((e as { name?: string } | null)?.name === "AbortError") return "timeout";
  return "error";
}

async function withTimeout(p: Provider, prompt: Prompt, ms: number): Promise<string> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new Timeout());
    }, ms);
  });
  try {
    // race: the timeout holds even if a provider ignores the abort signal
    return await Promise.race([p.generate(prompt, ac.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runExtraction(
  input: ExtractionInput,
  providers: Provider[],
  opts: RunOptions = {},
): Promise<{ result: ExtractionResult; model: string }> {
  const { timeoutMs = 10_000, budgetMs = 25_000, log = defaultLog } = opts;
  const prompt = buildPrompt(input);
  const ctx = referenceContext(input);
  const start = Date.now();

  for (const p of providers) {
    if (Date.now() - start > budgetMs) break;
    const t0 = Date.now();
    let outcome: string;
    try {
      const text = await withTimeout(p, prompt, timeoutMs);
      const parsed = parseModelOutput(text, ctx);
      if (parsed.ok) {
        log({ provider: p.name, model: p.model, outcome: "ok", ms: Date.now() - t0 });
        return { result: { provider: p.name, ...parsed.value }, model: p.model };
      }
      outcome = parsed.detail ? `${parsed.reason}(${parsed.detail})` : parsed.reason;
    } catch (e) {
      outcome = outcomeOf(e);
    }
    log({ provider: p.name, model: p.model, outcome, ms: Date.now() - t0 });
  }

  const t0 = Date.now();
  const result = rulesExtract(input);
  log({ provider: "rules", model: "rules", outcome: "ok", ms: Date.now() - t0 });
  return { result, model: "rules" };
}
