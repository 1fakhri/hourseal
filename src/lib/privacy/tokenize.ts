import { detect, normalizeName, assertNoRawIdentifiers, type Kind } from "./detect";

export { assertNoRawIdentifiers };
export type { Kind };

export type TokenMap = Map<string, { kind: Kind; value: string }>;
export type Span = { kind: Kind; token: string; start: number; end: number; raw: string };

const DIGIT_KINDS = new Set<Kind>(["ACC", "UTR", "PH", "NIK"]);

// Canonical form of a stored value, so the same identifier written differently maps to one token.
function canon(kind: Kind, value: string): string {
  if (DIGIT_KINDS.has(kind)) {
    return (value.trimStart().startsWith("+") ? "+" : "") + value.replace(/\D/g, "");
  }
  if (kind === "NAME") return normalizeName(value);
  return kind === "IFSC" ? value.toUpperCase() : value.toLowerCase();
}

const TOKEN_RE = /\[(?:UPI|IFSC|ACC|UTR|PH|NIK|EMAIL|NAME)-\d+\]/g;

/**
 * Replaces identifiers with `[KIND-n]`. Map values hold the first raw occurrence so that
 * detokenize round-trips exactly. Pass `existing` to keep numbering and tokens stable across calls
 * (the map is extended in place).
 */
export function tokenize(
  text: string,
  opts: { names: string[]; existing?: TokenMap },
): { text: string; map: TokenMap; spans: Span[] } {
  const map: TokenMap = opts.existing ?? new Map();
  const index = new Map<string, string>(); // `${kind}|${canonical}` -> token
  const counters = new Map<Kind, number>();
  for (const [token, v] of map) {
    index.set(`${v.kind}|${canon(v.kind, v.value)}`, token);
    const n = Number(/-(\d+)\]$/.exec(token)?.[1] ?? 0);
    if (n > (counters.get(v.kind) ?? 0)) counters.set(v.kind, n);
  }

  const spans: Span[] = [];
  const parts: string[] = [];
  let p = 0;
  for (const d of detect(text, { names: opts.names })) {
    const key = `${d.kind}|${canon(d.kind, d.raw)}`;
    let token = index.get(key);
    if (!token) {
      const n = (counters.get(d.kind) ?? 0) + 1;
      counters.set(d.kind, n);
      token = `[${d.kind}-${n}]`;
      index.set(key, token);
      map.set(token, { kind: d.kind, value: d.raw });
    }
    parts.push(text.slice(p, d.start), token);
    p = d.end;
    spans.push({ kind: d.kind, token, start: d.start, end: d.end, raw: d.raw });
  }
  parts.push(text.slice(p));
  return { text: parts.join(""), map, spans };
}

export function detokenize(text: string, map: TokenMap): string {
  return text.replace(TOKEN_RE, (t) => map.get(t)?.value ?? t);
}
