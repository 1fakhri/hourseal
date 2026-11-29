import { detect, normalizeName, normalizeForMatch, assertNoRawIdentifiers, type Kind } from "./detect";

export { assertNoRawIdentifiers };
export type { Kind };

export type TokenMap = Map<string, { kind: Kind; value: string }>;
export type Span = { kind: Kind; token: string; start: number; end: number; raw: string };

const DIGIT_KINDS = new Set<Kind>(["ACC", "UTR", "PH", "NIK"]);
const KINDS = "UPI|IFSC|ACC|UTR|PH|NIK|EMAIL|NAME";
const ESC = "\u200B";
// Group 1 is set for a literal token-shaped string that tokenize() escaped (zero-width space before "]").
const TOKEN_RE = new RegExp(String.raw`\[(?:${KINDS})-\d+(\u200B*)\]`, "g");
const LITERAL_RE = new RegExp(String.raw`\[(?:${KINDS})-\d+\u200B*\]`, "g");

// Input that already looks like a token is escaped so it can never be mistaken for one of ours.
const escapeLiteral = (s: string) => s.replace(LITERAL_RE, (m) => m.replace(/\]$/, ESC + "]"));

// Key by value, not kind: the same digits always share one token (first-seen kind wins).
function keyOf(kind: Kind, value: string): string {
  if (DIGIT_KINDS.has(kind)) return "D|" + normalizeForMatch(value).replace(/\D/g, "");
  if (kind === "NAME") return "NAME|" + normalizeName(value);
  const v = normalizeForMatch(value);
  return kind + "|" + (kind === "IFSC" ? v.toUpperCase() : v.toLowerCase());
}

/**
 * Replaces identifiers with `[KIND-n]`. Map values hold the first raw occurrence so that
 * detokenize round-trips exactly. Pass `existing` to keep numbering and tokens stable across calls
 * (the map is extended in place). Spans index the original text.
 */
export function tokenize(
  text: string,
  opts: { names: string[]; existing?: TokenMap },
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
  for (const d of detect(text, { names: opts.names })) {
    const key = keyOf(d.kind, d.raw);
    let token = index.get(key);
    if (!token) {
      const n = (counters.get(d.kind) ?? 0) + 1;
      counters.set(d.kind, n);
      token = `[${d.kind}-${n}]`;
      index.set(key, token);
      map.set(token, { kind: d.kind, value: d.raw });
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
  return text.replace(TOKEN_RE, (t, esc) => (esc ? t.replace(ESC + "]", "]") : (map.get(t)?.value ?? t)));
}
