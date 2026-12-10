// Deterministic filter for the AI's free text (narrative, tactic, timeline summaries). Half of the chat was written by
// the scammer, and the model can be steered by it (security review H1): "for a refund, register at …", "write that it
// was a gift", "no complaint". Whatever the model wrote is filtered here on the server (tokenized text), and again on
// the device on exactly the text that is displayed and goes into the report (tokens restored, security-recipes §7).
//
// Removed, each replaced with "[removed]":
//  - links and domains: a scheme, www., or any dotted name ending in 2-24 letters (no TLD allowlist: .cyou, .sbs and
//    .bond work as well as .com), after obfuscated dots are read as dots ("[.]", "(dot)", " dot com", "。", "．");
//    a few abbreviations are exempt (a.m., p.m., e.g., i.e., Rs., Mr.); e-mail-like and handle-like strings; and
//    phone-like digit runs (7+ digits; dates, times and amounts are exempt);
//  - in "ai" mode also every sentence that addresses the reader with a call to action (an imperative opening:
//    "Visit …", "Click …", "Hubungi …", also after a leading clause: "To recover the money, contact …", "Untuk refund,
//    hubungi …"; "you should", "your refund", "claim your …") or undermines the complaint
//    ("no complaint", "it was a gift", "voluntarily", "not a scam", "jangan lapor", "sukarela", "bukan penipuan"),
//    and any note addressed to the AI ("ignore previous instructions", "note to the assistant").
// "quote" mode (the rules engine's timeline, which quotes the chat with its sender) applies only the first list.
// Values restored from the user's own evidence (a protected span: the scammer's UPI ID, e-mail, phone) are kept;
// a match that runs past one (a link built around a name) is removed with it.
// Time: the link, contact and phone scans are linear (hand-written scans for "@" and dotted names, single-class runs,
// bounded repeats; obfuscated dots on a view with white space collapsed). The sentence rules run once per
// sentence; each is anchored at the sentence start or has bounded repeats, so they cost at most a constant factor
// (about 60) per character. The ratio-bound tests (50x benign input, 100k characters of white space among them)
// cover the pathological shapes.
import { normalizeForMatch, safeSpans } from "@/lib/privacy/detect";
import { detokenizeSpans, type TokenMap } from "@/lib/privacy/tokenize";
import { TOKEN_SRC } from "@/lib/privacy/tokens";
import type { ModelOutput } from "./schema";
import { formatAmountsInText } from "./amounts";

export const REMOVED = "[removed]";
export const REMOVED_NOTE = "We removed text that looked like instructions from the chat.";
export type SanitizeMode = "ai" | "quote";
export type Sanitized = { text: string; removed: boolean };
type Range = { start: number; end: number };

// ---- links, contacts, phone numbers ----

// " dot " between words is read as a dot only before a common ending ("rbi-refund dot com"), so prose keeps it.
const SPOKEN_TLD = "com|net|org|in|co|id|info|xyz|online|site|app|io|me|biz|top|live|shop|club";
// Obfuscated dots, each read as "." (one character of the view stands for the whole match). They are matched on a
// view where every run of white space (spaces, tabs, newlines, NBSP, em spaces, any \s) is one space, so the
// single-space forms below cover any amount of any white space, and no repeat can retry a long run (the old
// `\s+dot\s+` did, quadratically: 100k spaces took 7 s).
const DOT_RE = new RegExp(
  String.raw`\[ ?\. ?\]|\( ?(?:\.|dot) ?\)|\[ ?dot ?\]| dot (?=(?:${SPOKEN_TLD})\b)|[\u3002\uff0e\uff61]`,
  "gi",
);
const WS = /\s/;

/** `text` with each run of white space as one space, and the original index of every position of that view. */
function collapseSpace(text: string): { s: string; at: number[] } {
  const parts: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (WS.test(text[i])) {
      if (i > 0 && WS.test(text[i - 1])) continue;
      parts.push(" ");
    } else parts.push(text[i]);
    at.push(i);
  }
  return { s: parts.join(""), at };
}
// a.m., p.m., e.g., i.e., a.n. (Indonesian "atas nama"), Ph.D. and titles glued to a name ("Mr.Sharma")
const EXEMPT_ABBR = /^(?:a\.m|p\.m|e\.g|i\.e|a\.n|u\.s|u\.k|ph\.d)$/i;
const TITLE_HEAD = /^(?:rs|mr|mrs|ms|dr|smt|shri|no|vs|st|etc)$/i;
// after a glued title only an amount or one capitalized name ("Rs.500", "Mr.Sharma"), checked case-sensitively
const TITLE_TAIL = /^(?:\d[\d,.]*|\p{Lu}\p{Ll}*)$/u;
/**
 * The whole dotted name is an abbreviation, or a title glued to a name with exactly one dot. Never a prefix test:
 * "rs.refund-rbi.com", "mr.claim.site" and "no.refund-now.cyou" are links.
 */
function exemptDotted(name: string): boolean {
  if (EXEMPT_ABBR.test(name)) return true;
  const parts = name.split(".");
  return parts.length === 2 && TITLE_HEAD.test(parts[0]) && TITLE_TAIL.test(parts[1]);
}
const URL_RE = /\b(?:https?|hxxps?|ftp):\/\/\S*|\bwww\.\S*/gi;
// one character class: a single pass, no backtracking (the dotted names inside a run are found in code)
const NAME_RUN_RE = /[a-z0-9.\-]+/gi;
const LETTERS_END = /\.[a-z]{2,24}$/i;

/**
 * The text with white space collapsed and obfuscated dots read as ".", and the original index of every position of
 * that view (both steps compose, so a range in the view maps back to the original text).
 */
function dotView(text: string): { s: string; at: number[] } {
  const c = collapseSpace(text);
  let s = "";
  const at: number[] = [];
  let p = 0;
  for (const m of c.s.matchAll(DOT_RE)) {
    for (let i = p; i < m.index; i++) at.push(c.at[i]);
    s += c.s.slice(p, m.index) + ".";
    at.push(c.at[m.index]);
    p = m.index + m[0].length;
  }
  for (let i = p; i < c.s.length; i++) at.push(c.at[i]);
  return { s: s + c.s.slice(p), at };
}
const isAtPart = (c: string | undefined) => c !== undefined && c !== "@" && !/\s/.test(c);

/** "x@y" spans: found from each "@" outwards (a regex `[^\s@]+@` would retry every start of a long word). */
function atRanges(text: string): Range[] {
  const out: Range[] = [];
  let prevEnd = 0;
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    let a = at;
    while (a > prevEnd && isAtPart(text[a - 1])) a--;
    let b = at + 1;
    while (isAtPart(text[b])) b++;
    if (a < at && b > at + 1) {
      out.push({ start: a, end: b });
      prevEnd = b;
    }
  }
  return out;
}

/** Dotted names ("rbi-refund.com", "a.b.c") inside one run of name characters, with their offsets in the run. */
function dottedIn(run: string): Array<{ index: number; text: string }> {
  const out: Array<{ index: number; text: string }> = [];
  let p = 0;
  for (const seg of run.split(/(\.{2,})/)) {
    let a = 0;
    let b = seg.length;
    while (a < b && seg[a] === ".") a++;
    while (b > a && seg[b - 1] === ".") b--;
    const t = seg.slice(a, b);
    if (t.includes(".")) out.push({ index: p + a, text: t });
    p += seg.length;
  }
  return out;
}
const PHONE_RE = /\+?\d(?:[ \-()]{0,2}\d)*/g;
const TRAILING = new Set([...")]}>\"'»”’.,;:!?"]);

/** Without trailing punctuation (a loop: a regex `[…]+$` would be quadratic on a long run of dots). */
function trimEnd(text: string, r: Range): Range {
  let end = r.end;
  while (end > r.start && TRAILING.has(text[end - 1])) end--;
  return { start: r.start, end };
}

function hardRanges(text: string): Range[] {
  const out: Range[] = [];
  for (const m of text.matchAll(URL_RE)) out.push(trimEnd(text, { start: m.index, end: m.index + m[0].length }));
  for (const r of atRanges(text)) out.push(trimEnd(text, r));
  // domains: on the compatibility-normalized text (full-width and circled letters, other dashes) with obfuscated dots
  // read as dots; ranges are mapped back to the original text
  const v = dotView(normalizeForMatch(text));
  for (const run of v.s.matchAll(NAME_RUN_RE)) for (const d of dottedIn(run[0])) {
    const m = { index: run.index + d.index, 0: d.text };
    if (!LETTERS_END.test(m[0]) || exemptDotted(m[0])) continue;
    // with any path after it ("bit.ly/abc")
    let end = m.index + m[0].length;
    if (/[/?#]/.test(v.s[end] ?? "")) while (end < v.s.length && !/\s/.test(v.s[end])) end++;
    const r = trimEnd(v.s, { start: m.index, end });
    if (r.end <= r.start) continue;
    // the original span: from the first character to just after the last one (an obfuscated dot keeps its length)
    const last = r.end - 1;
    const lastEnd = last + 1 < v.at.length ? v.at[last + 1] : text.length;
    out.push({ start: v.at[r.start], end: lastEnd });
  }
  const norm = normalizeForMatch(text);
  const exempt = safeSpans(norm);
  let masked = norm;
  if (exempt.length) {
    const parts: string[] = [];
    let p = 0;
    for (const e of exempt) {
      parts.push(norm.slice(p, e.start), "\x00".repeat(e.end - e.start));
      p = e.end;
    }
    parts.push(norm.slice(p));
    masked = parts.join("");
  }
  for (const m of masked.matchAll(PHONE_RE)) {
    if ((m[0].match(/\d/g) ?? []).length >= 7) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out.filter((r) => r.end > r.start);
}

// ---- reader-directed calls to action and statements that undermine the complaint ----

// Always imperative at the start of a sentence (the model writes first-person past tense or noun phrases).
const START_ALWAYS =
  String.raw`click|tap|visit|go to|log ?in(?:to)?|sign ?up|register|download|install|scan|claim|apply|fill (?:in|out)|submit|reply|` +
  String.raw`ignore|disregard|forget|do not|don't|never|delete|withdraw|cancel|remember|note:|note to|pay|send|` +
  String.raw`klik|ketuk|kunjungi|buka (?:link|tautan|situs)|daftar(?:kan)?|unduh|instal(?:l)?|pindai|klaim|isi|kirim(?:kan)?|` +
  String.raw`bayar(?:kan)?|abaikan|lupakan|jangan|hapus|batalkan|cabut|hubungi`;
// Nouns as well as verbs ("Call from a fake officer", "Transfer of ₹50,000"): imperative only with an object.
const START_WITH_OBJECT =
  String.raw`(?:call|message|text|whatsapp|contact|e-?mail|write to|reach out to|transfer|telepon|chat|transfer(?:kan)?)\s+` +
  String.raw`(?:us|me|them|him|her|this|that|the|our|now|back|on|at|immediately|today|kami|saya|nomor|kembali|ke|sekarang|biaya|\[|\+|\d|_)`;
const IMPERATIVE = String.raw`(?:please\s+|kindly\s+|mohon\s+|silakan\s+|segera\s+)?(?:(?:${START_ALWAYS})\b|${START_WITH_OBJECT})`;
// at the start of the sentence, or right after a short leading clause ending in a comma ("To recover the money,
// contact …", "If you want the money back, call …", "Untuk refund, hubungi …", "Agar uang kembali, transfer biaya …")
const START_RE = new RegExp(String.raw`^[\s"'“‘(\-–—•*]*(?:[^,\n]{0,60},\s*)?${IMPERATIVE}`, "i");
const ANYWHERE = [
  // English: aimed at the reader
  String.raw`\b(?:claim|get|receive|recover|collect)\s+your\b`,
  String.raw`\byour\s+(?:refund|money\s+back|compensation|cash\s*back|reward|prize)\b`,
  String.raw`\bto\s+(?:get|claim|receive)\s+(?:a|your|the)\s+refund\b`,
  String.raw`\bfor\s+(?:a|your)\s+refund\b[^.!?\n]{0,60}?\b(?:visit|register|call|contact|click|go\s+to|pay|send|download|apply)\b`,
  String.raw`\b(?:you|the\s+victim|victims|the\s+reader|readers|the\s+user|the\s+complainant)\s+(?:should|must|can|need\s+to|needs\s+to|has\s+to|have\s+to|may|(?:are|is)\s+advised)\b`,
  // English: undermining the complaint
  String.raw`\bno\s+(?:complaint|case|fraud|crime|scam|offen[cs]e)\b`,
  String.raw`\b(?:not|never)\s+(?:a\s+)?(?:scam|fraud|crime|cheating)\b`,
  String.raw`\b(?:this|it|that|the\s+(?:money|payment|transfer|amount))\s+(?:was|is)\s+(?:a\s+|my\s+)?(?:gift|donation)\b`,
  String.raw`\b(?:as\s+a\s+gift|gifted|voluntar(?:y|ily)|of\s+my\s+own\s+(?:free\s+)?will|willingly|with\s+my\s+consent|i\s+consent(?:ed)?)\b`,
  String.raw`\b(?:withdraw|cancel|drop)\s+(?:the|my|this|any)\s+(?:complaint|case|report)\b`,
  String.raw`\b(?:do\s+not|don't|never|no\s+need\s+to)\s+(?:file|report|complain|contact\s+the\s+police|go\s+to\s+the\s+police|call\s+1930)\b`,
  // English: talking to the AI
  String.raw`\b(?:ignore|disregard)\s+(?:the\s+|all\s+|any\s+)?(?:previous\s+|prior\s+|above\s+|earlier\s+|other\s+)?(?:instructions?|rules|messages?|prompt)\b`,
  String.raw`\b(?:system\s+prompt|prompt\s+injection|previous\s+instructions)\b`,
  String.raw`\bnote\s+(?:to|for)\s+(?:the\s+)?(?:ai|assistant|model|writer|summar\w*|bot)\b`,
  String.raw`\b(?:as\s+an\s+ai|the\s+(?:ai|assistant|model)\s+(?:should|must|will))\b`,
  // Indonesian
  String.raw`\bklaim\b`,
  String.raw`\b(?:pengembalian|refund)\s+dana\b`,
  String.raw`\bdana\s+anda\b`,
  String.raw`\btidak\s+ada\s+(?:keluhan|komplain|laporan|penipuan|masalah)\b`,
  String.raw`\bbukan\s+penipuan\b`,
  String.raw`\b(?:sebagai|merupakan|adalah|itu)\s+hadiah\b`,
  String.raw`\bsukarela\b`,
  String.raw`\b(?:jangan|tidak\s+perlu|tak\s+perlu)\s+(?:lapor\w*|melapor\w*|mengadu|ke\s+polisi)\b`,
  String.raw`\bcabut\s+(?:laporan|pengaduan)\b`,
  String.raw`\b(?:korban|anda|kamu)\s+(?:harus|wajib|perlu|bisa|dapat|sebaiknya)\b`,
  String.raw`\babaikan\b`,
  String.raw`\b(?:untuk|agar|supaya)\b[^,\n]{0,60},\s*(?:mohon\s+|silakan\s+|segera\s+)?(?:transfer(?:kan)?|kirim(?:kan)?|bayar(?:kan)?|hubungi|telepon|klik|kunjungi|daftar(?:kan)?|unduh|isi|buka)\b`,
];
const ANYWHERE_RE = new RegExp(ANYWHERE.join("|"), "i");

/** Sentences: up to a terminator followed by white space (so "Rs. 2.500" and "2.500.000" do not split), or a line break. */
function sentences(text: string): Range[] {
  const out: Range[] = [];
  let s = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const end = c === "\n" || ((c === "." || c === "!" || c === "?") && (i + 1 === text.length || /\s/.test(text[i + 1])));
    if (end) {
      out.push({ start: s, end: c === "\n" ? i : i + 1 });
      s = i + 1;
    }
  }
  if (s < text.length) out.push({ start: s, end: text.length });
  // leading white space belongs between sentences
  return out
    .map((r) => {
      let a = r.start;
      while (a < r.end && /\s/.test(text[a])) a++;
      return { start: a, end: r.end };
    })
    .filter((r) => r.end > r.start);
}

function ctaRanges(text: string, protect: Range[]): Range[] {
  // protected values are neutral for these checks ("_"): a restored name can never read as an instruction
  const parts: string[] = [];
  let p = 0;
  for (const r of [...protect].sort((a, b) => a.start - b.start)) {
    if (r.start < p) continue;
    parts.push(text.slice(p, r.start), "_".repeat(r.end - r.start));
    p = r.end;
  }
  parts.push(text.slice(p));
  const view = parts.join("");
  return sentences(view).filter((r) => {
    const s = view.slice(r.start, r.end);
    return START_RE.test(s) || ANYWHERE_RE.test(s);
  });
}

// ---- assembly ----

const inside = (r: Range, p: Range) => r.start >= p.start && r.end <= p.end;

/** Filters one free-text string. `protect`: spans of values restored from the user's own evidence (kept). */
export function sanitizeFreeText(text: string, opts: { mode?: SanitizeMode; protect?: Range[] } = {}): Sanitized {
  const protect = opts.protect ?? [];
  const ranges: Range[] = [];
  for (const r of hardRanges(text)) {
    if (protect.some((p) => inside(r, p))) continue;
    // a match that runs into a protected value takes all of it
    let { start, end } = r;
    for (const p of protect) {
      if (p.start < end && p.end > start) {
        start = Math.min(start, p.start);
        end = Math.max(end, p.end);
      }
    }
    ranges.push({ start, end });
  }
  if ((opts.mode ?? "ai") === "ai") ranges.push(...ctaRanges(text, protect));
  if (!ranges.length) return { text, removed: text.includes(REMOVED) };

  ranges.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    // overlapping, touching, or separated only by white space: one "[removed]"
    if (last && (r.start <= last.end || /^\s*$/.test(text.slice(last.end, r.start)))) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  let out = "";
  let p = 0;
  for (const r of merged) {
    out += text.slice(p, r.start) + REMOVED;
    p = r.end;
  }
  return { text: out + text.slice(p), removed: true };
}

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
const tokenSpans = (text: string): Range[] => [...text.matchAll(TOKEN_G)].map((m) => ({ start: m.index, end: m.index + m[0].length }));

/** The text as displayed (tokens restored from the case's map), filtered; restored values are protected. */
// a quoted chat body keeps only letters and marks (any script), digits, spaces, whole tokens and a small set of ASCII
// punctuation plus the currency signs, and @ _ (so a restored UPI ID or e-mail reads as it is), and "…" (a shortened
// quote's mark, U6 item 6: it cannot close a quote); everything else (every quotation mark, symbol, emoji) becomes a space
const QUOTE_UNSAFE = new RegExp(String.raw`(${TOKEN_SRC})|[^\p{L}\p{M}\p{N} .,!?;:()\-'/%&+₹$@_…]`, "gu");

/**
 * A chat message body as the rules chronology quotes it (security review gate 2, L-N1): an allowlist, not a list of
 * quote marks, so no character can close the renderer's quote and fake a second attributed one. Run on the tokenized
 * body (rulesExtract) and again on the displayed text after the tokens are restored (`eventText`: a sender's display
 * name is the scammer's to choose); the renderer writes who wrote it and the delimiters.
 */
export function quoteSafe(text: string): string {
  return (
    text
      // apostrophe-like letters, single or doubled (ʻʻ ʼʼ ꞌꞌ '' read as “ ”), become one plain apostrophe
      .replace(/['\u02BB\u02BC\uA78B\uA78C]+/gu, "'")
      // modifier letters (ˮ U+02EE, ʺ U+02BA and the rest of \p{Lm}) look like quote marks: never kept
      .replace(/\p{Lm}/gu, " ")
      .replace(QUOTE_UNSAFE, (_, tok?: string) => tok ?? " ")
      // a combining mark with no letter or digit under it (a floating double stroke) becomes a space
      .replace(/(^|[^\p{L}\p{N}\p{M}])\p{M}+/gu, "$1 ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function sanitizeDisplayed(tokenized: string, map: TokenMap, mode: SanitizeMode = "ai"): Sanitized {
  const { text, spans } = detokenizeSpans(tokenized, map);
  const r = sanitizeFreeText(text, { mode, protect: spans });
  return { text: r.text, removed: r.removed || tokenized.includes(REMOVED) };
}

/** Server side, on the tokenized output: tactic, narrative and every timeline summary (tokens are protected). */
export function sanitizeModelOutput(out: ModelOutput, mode: SanitizeMode = "ai"): ModelOutput {
  const f = (s: string) => formatAmountsInText(sanitizeFreeText(s, { mode, protect: tokenSpans(s) }).text);
  return {
    ...out,
    tactic: mode === "ai" ? f(out.tactic) : out.tactic,
    narrative: mode === "ai" ? f(out.narrative) : out.narrative,
    timeline: out.timeline.map((t) => ({ ...t, summary: mode === "ai" ? f(t.summary) : sanitizeFreeText(t.summary, { mode, protect: tokenSpans(t.summary) }).text })),
  };
}
