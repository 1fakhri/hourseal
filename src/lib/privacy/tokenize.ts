import { detect, normalizeName, normalizeForMatch, digitsOf, assertNoRawIdentifiers, type DetectOptions, type Kind } from "./detect";
import { MAX_TOKEN_COUNTER, TOKEN_KIND_SRC } from "./tokens";

export { assertNoRawIdentifiers };
export type { Kind };

/**
 * Device-side hints, never sent. caseLike: the value was written after a case keyword (FIR, case, complaint…). part:
 * legacy, never written since U3: a map saved between U2 fix round 4 and U3 marks a value that was only part of its
 * sender field. It still reads back as its value, and is never a whole sender field's token (nor the anchor).
 */
export type TokenMap = Map<string, { kind: Kind; value: string; caseLike?: true; part?: string }>;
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
 * Who the names in this input are (UI gate 2, M1; U2 fix rounds 3-4). `names`, `senders` and `victims` (the picked
 * sender and the receipt's payer name) decide first-name linking only: never onto a victim, never a sender. `anchor`:
 * the victim's one token (victimAnchor), minted before anything is tokenized when the user picked who they are; it
 * alone decides who the victim is. Without links, no name is ever linked and there is no anchor.
 */
export type NameLinks = { names: string[]; senders: string[]; victims: string[]; anchor?: string };

/**
 * What a sender field is as a whole (U2 fix round 4, U3): the kind of the one detection that covers it whole
 * ("+91 99887 76655" is a PH); a NAME when none or several do ("Rahul 98765 43210", "+91 99887 76655 (Bank)", "🌸").
 */
function senderKind(field: string): Kind {
  const found = detect(field, { names: [field] });
  return found.length === 1 && found[0].start === 0 && found[0].end === field.length ? found[0].kind : "NAME";
}

/**
 * The victim's anchor token (U2 fix rounds 3-4): the token whose value is exactly the picked sender string, minted now
 * if the map has none. Its kind is what the picked string is as a whole sender field ("+91 99887 76655" is a PH); a
 * string that no one detection covers whole ("Rahul 98765 43210", "🌸") is a NAME. Call it before tokenizing
 * anything, so no other spelling can get there first.
 */
export function victimAnchor(map: TokenMap, victim: string): string {
  const kind = senderKind(victim);
  const own = [...map].find(([, v]) => v.kind === kind && v.value === victim && v.part === undefined)?.[0];
  if (own) return own;
  const n = Math.max(0, ...[...map].filter(([, v]) => v.kind === kind).map(([t]) => Number(/-(\d+)\]$/.exec(t)?.[1] ?? 0))) + 1;
  if (n > MAX_TOKEN_COUNTER) throw new Error("Too many identifiers to tokenize");
  const token = `[${kind}-${n}]`;
  map.set(token, { kind, value: victim });
  return token;
}

// A name as a link target (U3 fix round 1, ruling): letters of any script (with their combining marks), spaces,
// apostrophes, hyphens and dots, nothing else: "Merlyn D'Souza", "Siti Nur-Aini", "Anil K. Rao", "राहुल शर्मा".
const NAME_ONLY = /^[\p{L}\p{M}][\p{L}\p{M} '\u2019.\-]*$/u;

/**
 * True when the whole value is a name and nothing else: made only of NAME_ONLY's characters, and one detected name as a
 * whole. Never a sender field no one detection covers ("Rahul 98765 43210", U3) or a decorated contact name ("Rahul
 * (HDFC)", "Rahul 🏦"): a first name linked to one of those would read back with words its writer never typed. Pure,
 * so it is remembered.
 */
const wholeNames = new Map<string, boolean>();
function isWholeName(value: string): boolean {
  let v = wholeNames.get(value);
  if (v === undefined) {
    const found = NAME_ONLY.test(value) ? detect(value, { names: [value] }) : [];
    v = found.length === 1 && found[0].kind === "NAME" && found[0].start === 0 && found[0].end === value.length;
    if (wholeNames.size >= 1000) wholeNames.clear();
    wholeNames.set(value, v);
  }
  return v;
}

/**
 * The one full name in this input that a first name alone links to: a full name that starts with exactly that word,
 * in the same letter case (U2 fix round 1, Important 1: "rathore" or "RATHORE" is not "Rathore Singh"). None for the
 * victim's own name or sender, a sender's own name, or when two full names share the word. Only to a name and nothing
 * else (isWholeName, U3 fix round 1): "Rahul" in a message is not "Rahul 98765 43210", "Rahul (HDFC)" or "Rahul 🏦".
 * Those still count as full names that share the word, so "Rahul" never links when one of them and "Rahul Sharma"
 * both exist.
 */
function fullFor(raw: string, links: NameLinks): string | undefined {
  const senders = new Set(links.senders.map(nameKey));
  const victims = new Set(links.victims.map(nameKey));
  if (senders.has(nameKey(raw)) || victims.has(nameKey(raw))) return undefined;
  const first = exactName(raw).split(" ")[0];
  const fulls = links.names.map(exactName).filter((n) => n.includes(" ") && n.split(" ")[0] === first);
  if (new Set(fulls).size !== 1 || victims.has(nameKey(fulls[0])) || !isWholeName(fulls[0])) return undefined;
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
 *
 * Senders and names (U2 fix rounds 3-4, U3):
 * - `senders`: the ranges of `text` that are a chat line's sender field. Every sender field is exactly ONE token (the
 *   server refuses a chat line whose sender is not one token), never split into parts: the kind of the one detection
 *   that covers it whole, or a NAME valued as the raw field when none does (senderKind), so the digits in "Rahul 98765
 *   43210" are inside its NAME and never sent raw. A sender is its raw string, exactly: no case fold, no white space
 *   collapse, no digit key. A field that is exactly the anchor's value is the anchor. Any other field takes the token of
 *   a whole field (or a text value) written exactly so, never the anchor, or a new one: two distinct sender strings
 *   are two people.
 * - `asVictim`: the value is the receipt's payer side, the victim's own upload: its names are the anchor.
 * - In text: a name whose case-folded key (NFKC-stable only, nameKey) is the anchor's is the anchor; else its link
 *   (a first name to its one full name, same letter case); else the token first written exactly so; else the token of
 *   its case-folded key. A first name that links never holds the case-folded key, so "rathore" never reaches
 *   "Rathore Singh" through "Rathore" (round 1, Important 1).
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
    asVictim?: true;
  },
): { text: string; map: TokenMap; spans: Span[] } {
  const map: TokenMap = opts.existing ?? new Map();
  const index = new Map<string, string>();
  const counters = new Map<Kind, number>();
  const anchor = opts.links?.anchor && map.has(opts.links.anchor) ? opts.links.anchor : undefined;
  const anchored = anchor ? map.get(anchor) : undefined;
  const anchorKey = anchored?.kind === "NAME" ? nameKey(anchored.value) : undefined;
  // a whole sender field's token by its raw string, exactly (any kind; a text value written exactly so counts; a
  // legacy part-of-a-field value never); a NAME in text by its spelling, white space folded
  const bySender = new Map<string, string>();
  const byValue = new Map<string, string>();
  const claim = (token: string, v: { kind: Kind; value: string; part?: string }) => {
    const key = keyOf(v.kind, v.value);
    const linkable = v.kind === "NAME" && !!opts.links && !exactName(v.value).includes(" ") && !!fullFor(v.value, opts.links);
    if (!index.has(key) && !linkable) index.set(key, token);
    if (v.part === undefined && !bySender.has(v.value)) bySender.set(v.value, token);
    if (v.kind === "NAME" && !byValue.has(exactName(v.value))) byValue.set(exactName(v.value), token);
  };
  const mint = (kind: Kind, value: string): string => {
    const n = (counters.get(kind) ?? 0) + 1;
    if (n > MAX_TOKEN_COUNTER) throw new Error("Too many identifiers to tokenize");
    counters.set(kind, n);
    const token = `[${kind}-${n}]`;
    const v = { kind, value };
    map.set(token, v);
    claim(token, v);
    return token;
  };
  for (const [token, v] of map) {
    claim(token, v);
    const n = Number(/-(\d+)\]$/.exec(token)?.[1] ?? 0);
    if (n > (counters.get(v.kind) ?? 0)) counters.set(v.kind, n);
  }
  // the victim's own identifier written in text is hers by its key (her phone's digits, however spaced); never from a
  // sender field, which is matched by its raw string only (senderToken)
  if (anchor && anchored) index.set(keyOf(anchored.kind, anchored.value), anchor);

  // every sender field, whole: given to the detector as known spans, so nothing inside one is detected apart and the
  // guard fixpoint sees each as one token. The victim's own (exactly the anchor's value) are the anchor's kind,
  // whatever is (or is not) detected in them; any other is what it is as a whole (senderKind).
  const kinds = new Map<string, Kind>();
  const fields = (opts.senders ?? []).map((r) => {
    const raw = text.slice(r.start, r.end);
    if (anchored && raw === anchored.value) return { start: r.start, end: r.end, kind: anchored.kind };
    if (!kinds.has(raw)) kinds.set(raw, senderKind(raw));
    return { start: r.start, end: r.end, kind: kinds.get(raw)! };
  });

  // a whole sender field: its raw string exactly, never a digit key or a letter-case fold
  const senderToken = (d: { kind: Kind; raw: string }): string => {
    if (anchor && anchored && d.raw === anchored.value) return anchor;
    return bySender.get(d.raw) ?? mint(d.kind, d.raw);
  };
  const nameToken = (raw: string, key: string): string => {
    if (anchor && opts.asVictim) return anchor;
    if (anchor && anchorKey?.startsWith("f:") && nameKey(raw) === anchorKey) return anchor;
    const linked = linkedName(raw, map, opts.links);
    if (linked) {
      if (exactName(raw).includes(" ") && !index.has(key)) index.set(key, linked);
      return linked;
    }
    return byValue.get(exactName(raw)) ?? index.get(key) ?? mint("NAME", raw);
  };

  const spans: Span[] = [];
  const parts: string[] = [];
  let p = 0;
  for (const found of detect(text, { names: opts.names, extra: [...fields, ...(opts.extra ?? [])] })) {
    const d = opts.as === "REF" && (found.kind === "ACC" || found.kind === "UTR") ? { ...found, kind: "REF" as const } : found;
    const key = keyOf(d.kind, d.raw);
    const field = fields.some((r) => r.start === d.start && r.end === d.end);
    const token = field ? senderToken(d) : d.kind === "NAME" ? nameToken(d.raw, key) : (index.get(key) ?? mint(d.kind, d.raw));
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
