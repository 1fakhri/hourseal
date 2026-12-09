import { detect, normalizeName, normalizeForMatch, digitsOf, assertNoRawIdentifiers, type DetectOptions, type Kind } from "./detect";
import { MAX_TOKEN_COUNTER, TOKEN_KIND_SRC } from "./tokens";

export { assertNoRawIdentifiers };
export type { Kind };

/** caseLike: device-side hint that the value was written after a case keyword (FIR, case, complaint…); never sent. */
export type TokenMap = Map<string, { kind: Kind; value: string; caseLike?: true }>;
export type Span = { kind: Kind; token: string; start: number; end: number; raw: string };

// CASE is not here: a case number is keyed by its whole prefixed form, so it never shares a token with an account,
// a phone number or a reference written with the same digits (commit review, UI gate 2)
const DIGIT_KINDS = new Set<Kind>(["ACC", "UTR", "PH", "NIK", "OTP", "REF"]);
const ESC = "\u200B";
// Group 1 is set for a literal token-shaped string that tokenize() escaped (zero-width space before "]"). Any
// counter length, so an escaped literal with a long counter is restored too; only map entries are replaced.
const TOKEN_RE = new RegExp(String.raw`\[(?:${TOKEN_KIND_SRC})-\d+(\u200B*)\]`, "g");
// Any input that looks like one of our tokens (whatever its counter length) is escaped.
const LITERAL_RE = new RegExp(String.raw`\[(?:${TOKEN_KIND_SRC})-\d+\u200B*\]`, "g");

// Input that already looks like a token is escaped so it can never be mistaken for one of ours.
const escapeLiteral = (s: string) => s.replace(LITERAL_RE, (m) => m.replace(/\]$/, ESC + "]"));

/**
 * A name's identity: the exact name, case and white space folded, NFKC. Never a look-alike fold (commit review, UI
 * gate 2): "Meera lyer", "Meera 1yer" or a Cyrillic "е" is another name, so a scammer's look-alike can never take the
 * victim's label.
 */
export function nameKey(value: string): string {
  return normalizeName(value.normalize("NFKC"));
}

// Key by value, not kind: the same digits always share one token (first-seen kind wins).
function keyOf(kind: Kind, value: string): string {
  if (DIGIT_KINDS.has(kind)) return "D|" + digitsOf(value);
  if (kind === "NAME") return "NAME|" + nameKey(value);
  if (kind === "CASE") return "CASE|" + normalizeForMatch(value).toUpperCase().replace(/\s+/g, "");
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
 * Who the names in this input are, for linking a first name to its full name (UI gate 2, M1). Without it, no name is
 * ever linked.
 */
export type NameLinks = { names: string[]; senders: string[]; victims: string[] };

/**
 * One person, one label (UI gate 2, M1), under the commit review's limits: a first name alone ("Inspector Rathore"
 * after "Rathore Singh") takes the label of the one full name in this input that starts with exactly that word, and a
 * full name the label of that first name seen alone before it. Never onto the victim's own name or sender (a
 * scammer's "Meera" is not the victim), never a sender's own name (two senders are two people), never when two full
 * names share the word.
 */
function linkedName(raw: string, map: TokenMap, links: NameLinks | undefined): string | undefined {
  if (!links) return undefined;
  const k = nameKey(raw);
  const senders = new Set(links.senders.map(nameKey));
  const victims = new Set(links.victims.map(nameKey));
  if (senders.has(k) || victims.has(k)) return undefined;
  const words = k.split(" ");
  const fulls = links.names.map(nameKey).filter((n) => n.includes(" ") && n.split(" ")[0] === words[0]);
  if (new Set(fulls).size !== 1) return undefined;
  const full = fulls[0];
  if (victims.has(full)) return undefined;
  if (words.length === 1) {
    // the first name alone: the full name's label, once the full name has one
    return [...map].find(([, v]) => v.kind === "NAME" && nameKey(v.value) === full)?.[0];
  }
  // the full name itself: the label its first name got alone before it (never a sender's)
  if (k !== full) return undefined;
  return [...map].find(([, v]) => v.kind === "NAME" && nameKey(v.value) === words[0] && !senders.has(words[0]))?.[0];
}

/**
 * Replaces identifiers with `[KIND-n]`. Map values hold the first raw occurrence so that
 * detokenize round-trips exactly (a linked first name reads back as the full name it shares a label with). Pass
 * `existing` to keep numbering and tokens stable across calls (the map is extended in place). Spans index the
 * original text. `as: "REF"`: the value is a reference (a receipt's reference row), so a long number in it is a REF.
 */
export function tokenize(
  text: string,
  opts: { names: string[]; existing?: TokenMap; extra?: DetectOptions["extra"]; as?: "REF"; links?: NameLinks },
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
      token = linkedName(d.raw, map, opts.links);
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
