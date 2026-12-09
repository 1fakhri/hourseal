import { detect, normalizeName, normalizeForMatch, digitsOf, assertNoRawIdentifiers, type DetectOptions, type Kind } from "./detect";
import { MAX_TOKEN_COUNTER, TOKEN_KIND_SRC } from "./tokens";

export { assertNoRawIdentifiers };
export type { Kind };

/** caseLike: device-side hint that the value was written after a case keyword (FIR, case, complaint…); never sent. */
export type TokenMap = Map<string, { kind: Kind; value: string; caseLike?: true }>;
export type Span = { kind: Kind; token: string; start: number; end: number; raw: string };

const DIGIT_KINDS = new Set<Kind>(["ACC", "UTR", "PH", "NIK", "OTP", "CASE", "REF"]);
const ESC = "\u200B";
// Group 1 is set for a literal token-shaped string that tokenize() escaped (zero-width space before "]"). Any
// counter length, so an escaped literal with a long counter is restored too; only map entries are replaced.
const TOKEN_RE = new RegExp(String.raw`\[(?:${TOKEN_KIND_SRC})-\d+(\u200B*)\]`, "g");
// Any input that looks like one of our tokens (whatever its counter length) is escaped.
const LITERAL_RE = new RegExp(String.raw`\[(?:${TOKEN_KIND_SRC})-\d+\u200B*\]`, "g");

// Input that already looks like a token is escaped so it can never be mistaken for one of ours.
const escapeLiteral = (s: string) => s.replace(LITERAL_RE, (m) => m.replace(/\]$/, ESC + "]"));

/**
 * A name as one person (UI gate 2, M1): lower case, one space, and the letters a receipt reader confuses read as one
 * ("Meera lyer" on the receipt is "Meera Iyer" in the chat: l, 1 and | read as i, rn as m, 0 as o).
 */
export function nameKey(value: string): string {
  return normalizeName(value).replace(/[l1|]/g, "i").replace(/rn/g, "m").replace(/0/g, "o");
}

// Key by value, not kind: the same digits always share one token (first-seen kind wins).
function keyOf(kind: Kind, value: string): string {
  if (DIGIT_KINDS.has(kind)) return "D|" + digitsOf(value);
  if (kind === "NAME") return "NAME|" + nameKey(value);
  if (kind === "PAN") return "PAN|" + normalizeForMatch(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (kind === "AADHAAR") {
    // a masked Aadhaar is keyed with its mask; a full one by its digits (the same digits may be an account elsewhere)
    const v = normalizeForMatch(value).toUpperCase().replace(/[*•]/g, "X").replace(/[^0-9X]/g, "");
    return v.includes("X") ? "AADHAAR|" + v : "D|" + digitsOf(value);
  }
  const v = normalizeForMatch(value);
  return kind + "|" + (kind === "IFSC" ? v.toUpperCase() : v.toLowerCase());
}

/**
 * One person, one label (UI gate 2, M1): a first name alone ("Ibu Dewi") takes the label of the one full name it
 * starts ("Dewi Lestari"), and a full name the label of the first name seen alone before it. Never when two full
 * names share that first word: then each keeps its own label.
 */
function linkedName(raw: string, map: TokenMap): string | undefined {
  const k = nameKey(raw);
  const one = !k.includes(" ");
  const first = k.split(" ")[0];
  let hit: string | undefined;
  let fulls = 0;
  for (const [token, v] of map) {
    if (v.kind !== "NAME") continue;
    const vk = nameKey(v.value);
    if (vk.includes(" ") && vk.split(" ")[0] === first) {
      fulls++;
      if (one) hit = token;
    } else if (!one && vk === first) hit ??= token;
  }
  // a full name links to its first name only while no other full name starts with that word
  return fulls <= (one ? 1 : 0) ? hit : undefined;
}

/**
 * Replaces identifiers with `[KIND-n]`. Map values hold the first raw occurrence so that
 * detokenize round-trips exactly (a linked first name reads back as the full name it shares a label with). Pass
 * `existing` to keep numbering and tokens stable across calls (the map is extended in place). Spans index the
 * original text. `as: "REF"`: the value is a reference (a receipt's reference row), so a long number in it is a REF.
 */
export function tokenize(
  text: string,
  opts: { names: string[]; existing?: TokenMap; extra?: DetectOptions["extra"]; as?: "REF" },
): { text: string; map: TokenMap; spans: Span[] } {
  const map: TokenMap = opts.existing ?? new Map();
  const index = new Map<string, string>();
  const counters = new Map<Kind, number>();
  for (const [token, v] of map) {
    index.set(keyOf(v.kind, v.value), token);
    const n = Number(/-(\d+)\]$/.exec(token)?.[1] ?? 0);
    if (n > (counters.get(v.kind) ?? 0)) counters.set(v.kind, n);
  }

  const spans: Span[] = [];
  const parts: string[] = [];
  let p = 0;
  for (const found of detect(text, { names: opts.names, extra: opts.extra })) {
    const d = opts.as === "REF" && (found.kind === "ACC" || found.kind === "UTR") ? { ...found, kind: "REF" as const } : found;
    const key = keyOf(d.kind, d.raw);
    let token = index.get(key);
    if (!token && d.kind === "NAME") {
      token = linkedName(d.raw, map);
      if (token) index.set(key, token);
    }
    if (!token) {
      const n = (counters.get(d.kind) ?? 0) + 1;
      if (n > MAX_TOKEN_COUNTER) throw new Error("Too many identifiers to tokenize");
      counters.set(d.kind, n);
      token = `[${d.kind}-${n}]`;
      index.set(key, token);
      map.set(token, { kind: d.kind, value: d.raw });
    }
    if (d.caseLike) {
      const e = map.get(token);
      if (e && !e.caseLike) map.set(token, { ...e, caseLike: true });
    }
    parts.push(escapeLiteral(text.slice(p, d.start)), token);
    p = d.end;
    spans.push({ kind: d.kind, token, start: d.start, end: d.end, raw: d.raw });
  }
  parts.push(escapeLiteral(text.slice(p)));
  return { text: parts.join(""), map, spans };
}

/** Replaces only tokens present in this map; escaped literals are restored, unknown tokens are left alone. */
export function detokenize(text: string, map: TokenMap): string {
  return detokenizeSpans(text, map).text;
}

/** detokenize, plus where each restored value sits in the output (for filters that must keep those values intact). */
export function detokenizeSpans(text: string, map: TokenMap): { text: string; spans: Array<{ start: number; end: number }> } {
  const spans: Array<{ start: number; end: number }> = [];
  let out = "";
  let p = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    out += text.slice(p, m.index);
    const value = m[1] ? undefined : map.get(m[0])?.value;
    if (value !== undefined) {
      spans.push({ start: out.length, end: out.length + value.length });
      out += value;
    } else {
      out += m[1] ? m[0].replace(ESC + "]", "]") : m[0];
    }
    p = m.index + m[0].length;
  }
  return { text: out + text.slice(p), spans };
}
