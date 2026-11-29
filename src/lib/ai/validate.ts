// Output checks for every provider: JSON, then the zod schema, then references. A model may only cite
// tokens and source ids that exist in the request it was given.
import { parseChatLines } from "./prompt";
import { ModelOutput, RECEIPT_KEYS, TOKEN_SRC, type ExtractionInput } from "./schema";

export type RefContext = { tokens: Set<string>; sourceIds: Set<string> };

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
// Anything token-shaped, including kinds we never emit ("[FOO-1]") and long counters.
const TOKENISH_G = /\[[A-Za-z]{2,8}-\d+\]/g;

export function referenceContext(input: ExtractionInput): RefContext {
  const tokens = new Set<string>();
  const add = (s: string) => {
    for (const m of s.matchAll(TOKEN_G)) tokens.add(m[0]);
  };
  add(input.chat);
  const sourceIds = new Set(parseChatLines(input.chat).map((l) => l.id));
  for (const k of RECEIPT_KEYS) {
    const v = input.receipt[k];
    if (v && v.trim()) {
      add(v);
      sourceIds.add(`receipt.${k}`);
    }
  }
  return { tokens, sourceIds };
}

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
}

export type Rejection = "invalid_json" | "schema" | "unknown_token" | "unknown_source";

/** null when every token and source id in `out` exists in the input. */
export function checkReferences(out: ModelOutput, ctx: RefContext): Rejection | null {
  for (const s of strings(out)) {
    for (const m of s.matchAll(TOKENISH_G)) if (!ctx.tokens.has(m[0])) return "unknown_token";
  }
  const ids = [...out.timeline, ...out.payments, ...out.suspects].flatMap((x) => x.sourceIds);
  for (const id of ids) if (!ctx.sourceIds.has(id)) return "unknown_source";
  return null;
}

// Optional fields: a model may send null or "" for "unknown"; treat both as absent.
function dropEmptyOptionals(v: unknown): unknown {
  if (!v || typeof v !== "object" || !Array.isArray((v as { payments?: unknown }).payments)) return v;
  const o = v as { payments: unknown[] };
  return {
    ...o,
    payments: o.payments.map((p) => {
      if (!p || typeof p !== "object") return p;
      const q: Record<string, unknown> = { ...(p as Record<string, unknown>) };
      for (const k of ["at", "toToken", "refToken"]) if (q[k] === null || q[k] === "") delete q[k];
      return q;
    }),
  };
}

export function parseModelOutput(
  text: string,
  ctx: RefContext,
): { ok: true; value: ModelOutput } | { ok: false; reason: Rejection; detail?: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  const parsed = ModelOutput.safeParse(dropEmptyOptionals(json));
  if (!parsed.success) {
    // Paths and issue codes only (schema keys and array indices): never a value from the output.
    const i = parsed.error.issues[0];
    return { ok: false, reason: "schema", detail: `${i?.path.map(String).join(".") ?? ""}:${i?.code ?? ""}` };
  }
  const bad = checkReferences(parsed.data, ctx);
  if (bad) return { ok: false, reason: bad };
  return { ok: true, value: parsed.data };
}
