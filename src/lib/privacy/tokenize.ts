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
 * A name's identity (U2 fix round 1, Critical 1 and the scanner's follow-up): white space folded, and letter case
 * folded only for a name that NFKC leaves as it is, so a receipt's "MEERA IYER" is the chat's "Meera Iyer". A name NFKC
 * would change (math-bold or fullwidth letters, the Kelvin sign U+212A, the Ohm sign U+2126, the Angstrom sign
 * U+212B) is keyed by its own code points, in another namespace, so it never equals a folded key: toLowerCase alone
 * would turn the Kelvin sign into "k". No confusable fold either: "Meera lyer", "Meera 1yer" or a Cyrillic "е" is
 * another name, so a scammer's look-alike can never take the victim's label.
 */
export function nameKey(value: string): string {
  const v = exactName(value);
  return v.normalize("NFKC") === v ? "f:" + normalizeName(v) : "r:" + v;
}

/** A name as written: white space folded, letter case kept (linking compares names in this form). */
function exactName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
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
 * The one full name in this input that a first name alone links to: a full name that starts with exactly that word,
 * in the same letter case (U2 fix round 1, Important 1: "rathore" or "RATHORE" is not "Rathore Singh"). None for the
 * victim's own name or sender, a sender's own name, or when two full names share the word.
 */
function fullFor(raw: string, links: NameLinks): string | undefined {
  const senders = new Set(links.senders.map(nameKey));
  const victims = new Set(links.victims.map(nameKey));
  if (senders.has(nameKey(raw)) || victims.has(nameKey(raw))) return undefined;
  const first = exactName(raw).split(" ")[0];
  const fulls = links.names.map(exactName).filter((n) => n.includes(" ") && n.split(" ")[0] === first);
  if (new Set(fulls).size !== 1 || victims.has(nameKey(fulls[0]))) return undefined;
  return fulls[0];
}

/**
 * One person, one label (UI gate 2, M1), under the commit review's limits: a first name alone ("Inspector Rathore"
 * after "Rathore Singh") takes the label of the one full name in this input that starts with exactly that word, and a
 * full name the label of that first name seen alone before it. Never onto the victim's own name or sender (a
 * scammer's "Meera" is not the victim), never a sender's own name (two senders are two people), never when two full
 * names share the word, never across letter case.
 */
function linkedName(raw: string, map: TokenMap, links: NameLinks | undefined): string | undefined {
  if (!links) return undefined;
  const full = fullFor(raw, links);
  if (!full) return undefined;
  const words = exactName(raw).split(" ");
  if (words.length === 1) {
    // the first name alone: the full name's label, once the full name has one
    return [...map].find(([, v]) => v.kind === "NAME" && nameKey(v.value) === nameKey(full))?.[0];
  }
  // the full name itself: the label its first name got alone before it, written the same way (never a sender's)
  if (exactName(raw) !== full) return undefined;
  const senders = new Set(links.senders.map(nameKey));
  if (senders.has(nameKey(words[0]))) return undefined;
  return [...map].find(([, v]) => v.kind === "NAME" && exactName(v.value) === words[0])?.[0];
}

/**
 * Replaces identifiers with `[KIND-n]`. Map values hold the first raw occurrence so that
 * detokenize round-trips exactly (a linked first name reads back as the full name it shares a label with). Pass
 * `existing` to keep numbering and tokens stable across calls (the map is extended in place). Spans index the
 * original text. `as: "REF"`: the value is a reference (a receipt's reference row), so a long number in it is a REF.
 * `senders`: the ranges of `text` that are a chat line's sender field. A name there is a sender, matched exactly (U2
 * fix round 2): two sender names that differ in any way, letter case included, are two people, and a sender is the
 * victim only when written exactly as the victim's sender name.
 */
export function tokenize(
  text: string,
  opts: {
    names: string[];
    existing?: TokenMap;
    extra?: DetectOptions["extra"];
    as?: "REF";
    links?: NameLinks;
    senders?: ReadonlyArray<{ start: number; end: number }>;
  },
): { text: string; map: TokenMap; spans: Span[] } {
  const map: TokenMap = opts.existing ?? new Map();
  const index = new Map<string, string>();
  const counters = new Map<Kind, number>();
  // the token each NAME was first written as, exactly (letter case kept): a sender's only match
  const byValue = new Map<string, string>();
  // the victim's own spelling holds the case-folded key, so a text mention in another case ("MEERA IYER" in a
  // message, on a receipt) reads as the victim, never as a sender who merely wrote her name in capitals. The victims
  // in order: the sender the user said they are first, then the receipt's payer.
  const victims = (opts.links?.victims ?? []).map(exactName);
  const rank = (token: string | undefined): number => {
    const v = token ? map.get(token) : undefined;
    const i = v && v.kind === "NAME" ? victims.indexOf(exactName(v.value)) : -1;
    return i < 0 ? Infinity : i;
  };
  const claim = (kind: Kind, value: string, token: string) => {
    const key = keyOf(kind, value);
    if (!index.has(key) || (kind === "NAME" && rank(token) < rank(index.get(key)))) index.set(key, token);
    if (kind === "NAME" && !byValue.has(exactName(value))) byValue.set(exactName(value), token);
  };
  const mint = (kind: Kind, value: string): string => {
    const n = (counters.get(kind) ?? 0) + 1;
    if (n > MAX_TOKEN_COUNTER) throw new Error("Too many identifiers to tokenize");
    counters.set(kind, n);
    const token = `[${kind}-${n}]`;
    map.set(token, { kind, value });
    claim(kind, value, token);
    return token;
  };
  for (const [token, v] of map) {
    claim(v.kind, v.value, token);
    const n = Number(/-(\d+)\]$/.exec(token)?.[1] ?? 0);
    if (n > (counters.get(v.kind) ?? 0)) counters.set(v.kind, n);
  }

  // A sender's token: the one first written exactly so, else a new one (never a case-folded or linked match).
  // A NAME in text: its link (same letter case), else its case-folded key, unless that key's token is a first name
  // alone that links to a full name and this is the same word in another case (Important 1: "rathore" never inherits
  // "Rathore"'s link to "Rathore Singh"); then the token first written exactly so. A full name folds by case as before
  // (round 2: the receipt's "RAHUL SHARMA" is the chat's "Rahul Sharma").
  const nameToken = (raw: string, key: string, sender: boolean): string | undefined => {
    if (sender) return byValue.get(exactName(raw));
    const linked = linkedName(raw, map, opts.links);
    if (linked) {
      if (exactName(raw).includes(" ") && !index.has(key)) index.set(key, linked);
      return linked;
    }
    const folded = index.get(key);
    // a mention of the victim's name in another case is the victim's, even before her own line is seen (never a
    // sender's who wrote it first): her own spelling's token, made now if need be
    const vi = victims.findIndex((x) => nameKey(x) === nameKey(raw));
    if (vi >= 0 && rank(folded) === Infinity) return byValue.get(victims[vi]) ?? mint("NAME", victims[vi]);
    const v = folded ? map.get(folded) : undefined;
    const first = !!v && !exactName(v.value).includes(" ");
    if (folded && v && opts.links && first && exactName(v.value) !== exactName(raw) && fullFor(v.value, opts.links))
      return byValue.get(exactName(raw));
    return folded;
  };
  const inSender = (d: { start: number; end: number }) => (opts.senders ?? []).some((r) => r.start <= d.start && d.end <= r.end);

  const spans: Span[] = [];
  const parts: string[] = [];
  let p = 0;
  for (const found of detect(text, { names: opts.names, extra: opts.extra })) {
    const d = opts.as === "REF" && (found.kind === "ACC" || found.kind === "UTR") ? { ...found, kind: "REF" as const } : found;
    const key = keyOf(d.kind, d.raw);
    let token = d.kind === "NAME" ? nameToken(d.raw, key, inSender(d)) : index.get(key);
    if (!token) token = mint(d.kind, d.raw);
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
