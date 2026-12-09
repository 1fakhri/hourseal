// Shared identifier detector. Used for tokenization (before text goes to the AI provider) and,
// later, by the deterministic validators, so both decisions use one parser.
// Pure TypeScript, linear time: no nested or overlapping quantifiers, the separator class is
// disjoint from \d, and the handle scan is anchored on '@' with bounded look-around.
//
// Matching runs on a position-preserving normalized copy of the text (same UTF-16 length), so all
// spans index into the ORIGINAL text and raw values are sliced from it.
//
// Contract: tokenize() output passes assertNoRawIdentifiers() by construction. detect() ends with
// the guard's own checks (digit windows, IFSC, and the PAN / masked-Aadhaar / one-time-code shapes) run on
// the text as the guard will see it, and emits a span for everything the guard would refuse that no other
// span covers; every exemption (dates, times, currency) fails closed.
import { TOKEN_SRC, type Kind } from "./tokens";

export type { Kind };

export type Detection = {
  kind: Kind;
  start: number;
  end: number;
  raw: string;
  normalized: string;
  /** a hint only (never a kind): the number follows a case, FIR, complaint or acknowledgement keyword */
  caseLike?: true;
};

export type DetectOptions = {
  names?: string[];
  /**
   * Spans the caller already knows are identifiers (the chat pass marks a bare reply such as "482915" after "send the
   * OTP" as a code): taken first, as they are, and included in the guard fixpoint. detect() stays pure.
   */
  extra?: Array<{ start: number; end: number; kind: Kind }>;
};
type Span = { start: number; end: number };

// Zero-width padding emitted after a digit that needs more than one UTF-16 unit; it is neither a
// digit nor a separator, so it never counts towards the 2-separator cap.
const PAD = "\x01";
// Digits with at most 2 separator chars between them. Line breaks are NOT separators, so a run never
// crosses a line. Each repetition consumes one digit and the separator class is disjoint from \d.
const NUMBER_RUN_SRC = String.raw`\+?\d\x01*(?:[ .\-/()_,]{0,2}\d\x01*)*`;
const SEP = String.raw`[ .\-/()_,]`;

const LOCAL = /[A-Za-z0-9._-]/;
const DOMAIN_CH = /[A-Za-z0-9-]/;
const IFSC_SRC = String.raw`\b[A-Z]{4}0[A-Z0-9]{6}\b`;
const UTR_KEYWORD = /utr|rrn|ref|transaction\s*id/i;
const ACC_KEYWORD = /a\/c|acct|account|rek/i;
const AADHAAR_KEYWORD = /aadha?ar|\buid(?:ai)?\b|आधार/i;
const WINDOW = 20;
const MASK = "\x00";

// ---- exemptions (never identifiers). Every one is bounded in digit count and fails closed. ----

const CURRENCY_SRC =
  String.raw`(?<![A-Za-z])(Rp|IDR|Rs\.?|₹|INR)[ ]?` +
  String.raw`((?:[1-9]\d{0,2}(?:[.,]\d{3})+|[1-9]\d?(?:,\d{2})*,\d{3}))(?:[.,]\d{2})?(?![.,]?\d)`;
const DATE_PART =
  String.raw`(?:(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:(?:19|20)\d\d|\d\d)` +
  String.raw`|(?:19|20)\d\d-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01]))`;
const CLOCK = String.raw`(?:[01]?\d|2[0-3])[.:][0-5]\d(?:[.:][0-5]\d)?`;
const CLOCK12 = String.raw`(?:0?[1-9]|1[0-2])[.:][0-5]\d(?:[.:][0-5]\d)?[ ]?[ap]\.?m\.?`;
const DATETIME_SRC =
  String.raw`(?<!\d${SEP}{0,2})${DATE_PART}(?:(?:[ ]|, )(?:${CLOCK12}|${CLOCK}))?(?!${SEP}{0,2}\d)`;
const TIME_SRC = String.raw`(?<![\d:.])(?:${CLOCK12}|${CLOCK})(?![.:]?\d)`;

function digitCount(s: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) count++;
  }
  return count;
}

function matchAll(re: RegExp, text: string, accept?: (m: RegExpExecArray) => boolean): Span[] {
  const out: Span[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    if (!accept || accept(m)) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * Spans that are exempt from the digit rules: currency amounts, calendar dates with optional time,
 * and valid clock times. Sorted and non-overlapping. Shared by detect and the guard.
 */
export function safeSpans(norm: string): Span[] {
  const currency = matchAll(new RegExp(CURRENCY_SRC, "gi"), norm, (m) => {
    const intDigits = digitCount(m[2]);
    const cap = /^(?:rp|idr)$/i.test(m[1]) ? 12 : /,\d{2},/.test(m[2]) ? 11 : 12;
    return intDigits <= cap;
  });
  const all = [
    ...currency,
    ...matchAll(new RegExp(DATETIME_SRC, "gi"), norm),
    ...matchAll(new RegExp(TIME_SRC, "gi"), norm),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Span[] = [];
  let end = -1;
  for (const s of all) {
    if (s.start >= end) {
      out.push(s);
      end = s.end;
    }
  }
  return out;
}

function isLetterAt(s: string, i: number): boolean {
  const c = s.charCodeAt(i);
  if (c < 128) return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  return /\p{L}/u.test(s[i]);
}

/**
 * The guard's window scan, shared with detect: digits are counted across anything that is not a
 * letter (separators, punctuation, line breaks); only a real letter resets the count. Exempt spans
 * are skipped without resetting, so they cannot be used to split an identifier.
 */
export function flaggedWindows(s: string, exempt: Span[]): Span[] {
  const out: Span[] = [];
  let count = 0;
  let first = -1;
  let last = -1;
  let ei = 0;
  const flush = () => {
    if (count >= 9) out.push({ start: first, end: last + 1 });
    count = 0;
    first = -1;
  };
  for (let i = 0; i < s.length; i++) {
    if (ei < exempt.length && i >= exempt[ei].start) {
      i = Math.max(i, exempt[ei].end - 1);
      ei++;
      continue;
    }
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (first < 0) first = i;
      last = i;
      count++;
    } else if (isLetterAt(s, i)) {
      flush();
    }
  }
  flush();
  return out;
}

// ---- normalization ----

const dvCache = new Map<number, number>();
const isNd = (cp: number) => cp >= 0 && /\p{Nd}/u.test(String.fromCodePoint(cp));

function digitValue(cp: number): number {
  const hit = dvCache.get(cp);
  if (hit !== undefined) return hit;
  let z = cp;
  let k = 0;
  while (k < 60 && isNd(z - 1)) {
    z--;
    k++;
  }
  const v = (cp - z) % 10;
  dvCache.set(cp, v);
  return v;
}

const INVISIBLE = /[\s\p{Cf}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]/u;
// Invisible characters that are not whitespace (format marks such as U+200E, zero-width joiners, variation selectors).
// Handle matching reads straight through them (security review gate 2, L-N6): "x\u200E@y" is the handle "x@y", where
// the length-keeping normalisation would have shown a space.
const IGNORABLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]/u;
/** Per UTF-16 index of `text`: 1 where the character there is an ignorable mark (and not whitespace). */
function ignorableMask(text: string): Uint8Array {
  const ign = new Uint8Array(text.length);
  if (/^[\x00-\x7f]*$/.test(text)) return ign;
  let i = 0;
  for (const ch of text) {
    if (IGNORABLE.test(ch) && !/\p{White_Space}/u.test(ch)) ign.fill(1, i, i + ch.length);
    i += ch.length;
  }
  return ign;
}
/** `s` (index-aligned with the text `ign` was made from) with the marked code units deleted, not replaced by a space. */
function dropMarked(s: string, ign: Uint8Array): string {
  if (!ign.includes(1)) return s;
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) if (!ign[i]) out.push(s[i]);
  return out.join("");
}
const isBreak = (cp: number) => cp === 10 || cp === 13 || cp === 0x85 || cp === 0x2028 || cp === 0x2029;

/** A non-ASCII char whose NFKC form is longer than itself and contains digits (circled 10, etc.). */
function isCompatDigit(ch: string): boolean {
  if (ch.charCodeAt(0) < 128 || /\p{Nd}/u.test(ch)) return false;
  const n = ch.normalize("NFKC");
  return n.length !== ch.length && /\d/.test(n);
}

/** ASCII digits of a raw value, with Unicode and compatibility digits mapped. */
export function digitsOf(raw: string): string {
  let out = "";
  for (const ch of raw) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 48 && cp <= 57) out += ch;
    else if (cp > 127) out += /\p{Nd}/u.test(ch) ? String(digitValue(cp)) : ch.normalize("NFKC").replace(/\D/g, "");
  }
  return out;
}

/**
 * Position-preserving normalization (output has the same length as the input): line breaks stay
 * line breaks; other whitespace, control and invisible characters become a space; Unicode digits
 * become ASCII digits (padded with a non-separator filler); NFKC is applied where it keeps the length.
 */
export function normalizeForMatch(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) {
    return text.replace(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/g, " ").replace(/\r/g, "\n");
  }
  const out: string[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (isBreak(cp)) out.push("\n");
    else if (cp < 128) out.push(cp < 32 || cp === 127 ? " " : ch);
    else if (/\p{Nd}/u.test(ch)) out.push(String(digitValue(cp)) + PAD.repeat(ch.length - 1));
    else if (INVISIBLE.test(ch)) out.push(" ".repeat(ch.length));
    else {
      const n = ch.normalize("NFKC");
      if (n.length === ch.length) out.push(INVISIBLE.test(n) ? " ".repeat(n.length) : n);
      else if (/\d/.test(n)) out.push(/\d/.exec(n)![0] + PAD.repeat(ch.length - 1));
      else out.push(ch);
    }
  }
  return out.join("");
}

/** True if the text contains a character whose compatibility form hides extra digits. */
export function hasCompatDigit(text: string): boolean {
  if (/^[\x00-\x7f]*$/.test(text)) return false;
  for (const ch of text) if (isCompatDigit(ch)) return true;
  return false;
}

function compatDigitSpans(text: string): Span[] {
  if (/^[\x00-\x7f]*$/.test(text)) return [];
  const out: Span[] = [];
  let i = 0;
  let open = -1;
  for (const ch of text) {
    if (isCompatDigit(ch)) {
      if (open < 0) open = i;
    } else if (open >= 0) {
      out.push({ start: open, end: i });
      open = -1;
    }
    i += ch.length;
  }
  if (open >= 0) out.push({ start: open, end: i });
  return out;
}

function maskSpans(text: string, spans: Span[], fill: string = MASK): string {
  if (!spans.length) return text;
  const parts: string[] = [];
  let p = 0;
  for (const d of [...spans].sort((a, b) => a.start - b.start)) {
    if (d.start < p) continue;
    parts.push(text.slice(p, d.start), fill.repeat(d.end - d.start));
    p = d.end;
  }
  parts.push(text.slice(p));
  return parts.join("");
}

// ---- guard shapes: PAN, masked Aadhaar, one-time codes. One function each, shared by detect and the guard. ----

// India PAN: five letters, four digits, a letter ("ABCDE1234F", any case); also written with spaces or hyphens
// between the parts ("ABCDE 1234 F", "ABCDE-1234-F"), in capitals only, so prose ("since 2026 a") never matches.
const PAN_SRC = String.raw`\b[A-Z]{5}\d{4}[A-Z]\b`;
const PAN_SPACED_SRC = String.raw`\b[A-Z]{5}(?:[ \-]\d{4}[ \-]?|\d{4}[ \-])[A-Z]\b`;
// Aadhaar written 4-4-4 with at least one group masked (X, *, bullet) and at least one group of digits. An
// unmasked 12-digit Aadhaar is a digit run (classifyNumber names it AADHAAR next to the keyword; the window rule
// refuses it raw).
const AAD_GROUP = String.raw`(?:\d{4}|[Xx*•]{4})`;
const AADHAAR_MASKED_SRC = String.raw`(?<![\p{L}\p{N}*•])${AAD_GROUP}[ \-]?${AAD_GROUP}[ \-]?${AAD_GROUP}(?![\p{L}\p{N}*•])`;
// A one-time code: 4-8 digits (one space, hyphen, dot or comma allowed between any two: "482 915", "48.29.15",
// "4829,15") within OTP_WINDOW characters of a keyword. "otp", "kode" and "passcode" may run straight into the code
// ("OTP482915", "kodenya"). Not part of a longer number (no digit next to it through one separator), not an amount
// (no currency before, no currency word after), not a message id of the AI chat format ("\nm1234 | ").
const OTP_KEYWORD_SRC =
  String.raw`\b(?:otp|kode|passcode)|\b(?:one[ \-]time (?:password|code|pin)|codes?|pin|verification|verifikasi)\b`;
/** A one-time-code keyword (also used by the chat pass to read a bare reply as a code). */
export const OTP_KEYWORD_RE = new RegExp(OTP_KEYWORD_SRC, "i");
const OTP_RUN_SRC =
  String.raw`(?<![\d\x01][ .,:/\-]?)(?<!(?:Rp|IDR|Rs\.?|₹|INR)[ ]?)(?<!(?:^|\n)m)` +
  String.raw`\d\x01*(?:[ .,\-]?\d\x01*){3,7}(?![ .,:/\-]?\d)(?![ ]?(?:rupees?|rs\b|inr\b|rupiah|rb\b|ribu|juta|k\b|lakh|crore))`;
// "20 November 2026", "Nov 20, 2026": a year next to a month name is not a code.
const MONTH = String.raw`(?:jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch|et)?|apr(?:il)?|may|mei|jun[ei]?|jul[iy]?|aug(?:ust)?|agu(?:stus)?|sep(?:t(?:ember)?)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cs](?:ember)?)`;
const MONTH_DATE_SRC = String.raw`(?<![\p{L}\d])(?:\d{1,2}(?:st|nd|rd|th)? )?${MONTH}\.?,? (?:\d{1,2},? )?(?:19|20)\d\d(?!\d)`;
const OTP_WINDOW = 40;

type Shape = Span & { kind: "PAN" | "AADHAAR" | "OTP" };

function panSpans(s: string): Span[] {
  const all = [...matchAll(new RegExp(PAN_SRC, "gi"), s), ...matchAll(new RegExp(PAN_SPACED_SRC, "g"), s)];
  return all.sort((a, b) => a.start - b.start).filter((x, i, xs) => i === 0 || x.start >= xs[i - 1].end);
}

function maskedAadhaarSpans(s: string): Span[] {
  return matchAll(new RegExp(AADHAAR_MASKED_SRC, "gu"), s, (m) => /\d{4}/.test(m[0]) && /[Xx*•]{4}/.test(m[0]));
}

function otpSpans(s: string): Span[] {
  const kws = matchAll(new RegExp(OTP_KEYWORD_SRC, "gi"), s);
  if (!kws.length) return [];
  const base = maskSpans(s, [...safeSpans(s), ...matchAll(new RegExp(MONTH_DATE_SRC, "giu"), s)]);
  const out: Span[] = [];
  let k = 0;
  for (const r of matchAll(new RegExp(OTP_RUN_SRC, "gi"), base)) {
    while (k < kws.length && kws[k].end < r.start - OTP_WINDOW) k++;
    for (let j = k; j < kws.length && kws[j].start <= r.end + OTP_WINDOW; j++) {
      const kw = kws[j];
      if ((kw.end <= r.start && r.start - kw.end <= OTP_WINDOW) || (kw.start >= r.end && kw.start - r.end <= OTP_WINDOW)) {
        out.push(r);
        break;
      }
    }
  }
  return out;
}

/**
 * Everything the guard refuses by shape (PAN, masked Aadhaar, one-time code) in `s`, where a token (or a detected
 * span) is one NUL character. PAN and Aadhaar first; a code is looked for with those masked.
 */
function shapeSpans(s: string): Shape[] {
  const out: Shape[] = [
    ...panSpans(s).map((x) => ({ ...x, kind: "PAN" as const })),
    ...maskedAadhaarSpans(s).map((x) => ({ ...x, kind: "AADHAAR" as const })),
  ];
  const rest = maskSpans(s, out);
  out.push(...otpSpans(rest).map((x) => ({ ...x, kind: "OTP" as const })));
  return out;
}

/** `text` with every span collapsed to one NUL (as the guard sees each token), and each position's original index. */
function collapse(text: string, spans: Span[]): { s: string; at: number[] } {
  const parts: string[] = [];
  const at: number[] = [];
  let p = 0;
  for (const d of [...spans].sort((a, b) => a.start - b.start)) {
    if (d.start < p) continue;
    parts.push(text.slice(p, d.start), MASK);
    for (let i = p; i < d.start; i++) at.push(i);
    at.push(d.start);
    p = d.end;
  }
  parts.push(text.slice(p));
  for (let i = p; i < text.length; i++) at.push(i);
  return { s: parts.join(""), at };
}

// ---- titled names: a title (any case), then 1-3 capitalized words (case-sensitive, so plain words stay) ----

// Titles that are never abbreviated: no period after them, so "selesai Bu. Mohon transfer" is a sentence end.
const TITLES = ["Sub-Inspector", "Inspector", "Officer", "Constable", "SI", "DCP", "ACP", "CBI", "Bapak", "Pak", "Ibu", "Bu", "Mbak", "Mas"];
// Abbreviated titles: the period is allowed ("Mr. Sharma", "Insp. Vikram").
const DOT_TITLES = ["Insp", "Mrs", "Mr", "Ms", "Dr", "Smt", "Shri"];
const anyCase = (t: string) => t.replace(/[A-Za-z]/g, (c) => `[${c.toUpperCase()}${c.toLowerCase()}]`);
const TITLE_SRC = String.raw`(?:(?:${TITLES.map(anyCase).join("|")})|(?:${DOT_TITLES.map(anyCase).join("|")})\.?)`;
// "Rathore", "RATHORE" (text in capitals), "O'Brien", "Mehta-Rao"
const CAP = String.raw`\p{Lu}(?:\p{Ll}+|\p{Lu}+)`;
const NAME_WORD = String.raw`(?:\p{Lu}['’]\p{Lu}\p{Ll}+|${CAP})(?:-${CAP})?`;
const TITLED_NAME_SRC =
  String.raw`(?<![\p{L}\p{N}])(?:${TITLE_SRC}[ ]{1,3}){1,3}` +
  String.raw`(${NAME_WORD}(?:[ ]{1,3}${NAME_WORD}){0,2})(?![\p{L}\p{N}])`;

function detectTitledNames(base: string, text: string, out: Detection[]): void {
  const re = new RegExp(TITLED_NAME_SRC, "gud");
  let m: RegExpExecArray | null;
  while ((m = re.exec(base)) !== null) {
    const [start, end] = m.indices![1];
    out.push({ kind: "NAME", start, end, raw: text.slice(start, end), normalized: normalizeName(base.slice(start, end)) });
  }
}

// ---- detectors ----

function detectHandles(norm: string, text: string, out: Detection[]): void {
  // ignorable marks are read through (L-N6), as the guard reads the text with them deleted: they neither end a handle
  // nor count toward its length, however many there are. prev[i] / next[i]: the nearest index before i / at or after i
  // that is not a mark (-1 / n when none), computed once, so a scan step is one jump whatever the run of marks.
  const ign = ignorableMask(text);
  const n = norm.length;
  const prev = new Int32Array(n + 1);
  const next = new Int32Array(n + 1);
  for (let i = 0, last = -1; i <= n; i++) {
    prev[i] = last;
    if (i < n && !ign[i]) last = i;
  }
  for (let i = n, nx = n; i >= 0; i--) {
    if (i < n && !ign[i]) nx = i;
    next[i] = nx;
  }
  let from = 0;
  let at = norm.indexOf("@");
  while (at !== -1) {
    // s: the first character of the handle (never a mark)
    let s = at;
    let left = 0;
    for (let j = prev[s]; left < 256 && j >= from && LOCAL.test(norm[j]); j = prev[j]) {
      s = j;
      left++;
    }
    // e: just after the last character of the handle (never a mark)
    let e = at + 1;
    let right = 0;
    const step = (cap: number) => {
      for (let j = next[e]; right < cap && j < n && DOMAIN_CH.test(norm[j]); j = next[j + 1]) {
        e = j + 1;
        right++;
      }
    };
    step(253);
    if (left >= 1 && right >= 1) {
      let kind: Kind = "UPI";
      // a dot followed by more domain labels makes it an e-mail (marks around the dot read through too)
      for (let dot = next[e]; dot < n && norm[dot] === "." && next[dot + 1] < n && DOMAIN_CH.test(norm[next[dot + 1]]) && right < 253; dot = next[e]) {
        kind = "EMAIL";
        e = dot + 1;
        step(253);
      }
      out.push({ kind, start: s, end: e, raw: text.slice(s, e), normalized: dropMarked(norm.slice(s, e), ign.subarray(s, e)).toLowerCase() });
      from = e;
      at = norm.indexOf("@", e);
    } else {
      at = norm.indexOf("@", at + 1);
    }
  }
}

function classifyNumber(norm: string, start: number, end: number, digits: string, plus: boolean): Kind {
  const n = digits.length;
  if (plus) return "PH";
  const around = norm.slice(Math.max(0, start - WINDOW), start) + " " + norm.slice(end, end + WINDOW);
  if (n === 12 && AADHAAR_KEYWORD.test(around)) return "AADHAAR";
  if (n === 12 && UTR_KEYWORD.test(around)) return "REF";
  if (n === 16) return "NIK";
  if (n >= 10 && n <= 13 && digits.startsWith("08")) return "PH";
  if (n === 10 && /[6-9]/.test(digits[0]) && !ACC_KEYWORD.test(around)) return "PH";
  if (n === 12 && /^91[6-9]/.test(digits)) return "PH";
  return "ACC";
}

function detectNumbers(norm: string, base: string, text: string, out: Detection[]): void {
  const re = new RegExp(NUMBER_RUN_SRC, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(base)) !== null) {
    const raw = m[0];
    if (digitCount(raw) < 9) continue;
    const start = m.index;
    const end = start + raw.length;
    const plus = raw.charCodeAt(0) === 43;
    const digits = raw.replace(/\D/g, "");
    const caseLike = isCaseNumberAt(norm, start);
    // a case number written the way police write one ("FIR No. MCC/2026/11842": a slash inside it, or a letter prefix
    // joined by one) is a CASE token, its prefix inside it (UI gate 2, M1). It is keyed by that whole form, so the same
    // digits written bare elsewhere stay an account; "Case number 50100123456789" stays an account too, asked about as
    // a possible case number (the F3 hint). Either way the user decides: a CASE token is still a suspect row.
    const from = caseLike && !plus ? casePrefixStart(base, start) : start;
    if (caseLike && !plus && (raw.includes("/") || from < start)) {
      out.push({ kind: "CASE", start: from, end, raw: text.slice(from, end), normalized: digits, caseLike: true });
      continue;
    }
    out.push({
      kind: classifyNumber(norm, start, end, digits, plus),
      start,
      end,
      raw: text.slice(start, end),
      normalized: plus ? "+" + digits : digits,
      ...(caseLike ? { caseLike: true as const } : {}),
    });
  }
}

// A police case, FIR, complaint or acknowledgement number ("FIR No. MCC/2026/11842", "nomor laporan 2026 1120 8841",
// "LP/B/2026/1120/88"): the keyword, at most one connector ("no", "no.", "number", "nomor", "id", "#", ":"), maybe a
// slash-style id prefix ("MCC/", "B/"), then the number. A HINT for the review screen only: it never changes a token's
// kind, whether it is a suspect, or what the AI is sent (the scammer writes the chat, so it decides nothing).
const CASE_PREFIX_RE =
  /(?:^|[^\p{L}\p{N}])(?:fir|case|complaint|acknowledge?ment|ack|laporan|lp)(?:\s*(?:no\.?|number|nomor|num|id|#)|\s*[:#])?\s*[:#]?\s*(?:\/?[A-Za-z]{1,6}\/)*\/?$/iu;

// letter groups joined to the number by slashes ("MCC/", "LP/B/"), at most three, read back from the number
const CASE_ID_PREFIX_RE = /(?:[A-Za-z]{1,6}\/){1,3}$/;
/** Where a slash-style case number starts: before its letter prefix ("MCC/2026/11842"), never across a masked span. */
function casePrefixStart(base: string, start: number): number {
  const m = CASE_ID_PREFIX_RE.exec(base.slice(Math.max(0, start - 21), start));
  if (!m) return start;
  const from = start - m[0].length;
  // the prefix must start a word: "FIR No. MCC/…", not the tail of a longer word
  return from > 0 && /[\p{L}\p{N}]/u.test(base[from - 1]) ? start : from;
}

/** The number (or token) starting at `start` directly follows a case-number keyword (see above). */
export function isCaseNumberAt(text: string, start: number): boolean {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  return CASE_PREFIX_RE.test(text.slice(Math.max(lineStart, start - 40), start));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

function letterCount(s: string): number {
  return (s.match(/\p{L}/gu) ?? []).length;
}

/** Each sender name, plus its first word alone when that has at least 3 letters. */
export function expandNames(names: string[]): string[] {
  const set = new Set<string>();
  for (const n of names) {
    const full = n.trim().replace(/\s+/g, " ");
    if (letterCount(full) < 2) continue;
    set.add(full);
    const first = full.split(" ")[0];
    if (letterCount(first) >= 3) set.add(first);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

function detectNames(base: string, text: string, names: string[], out: Detection[]): void {
  const list = expandNames(names);
  if (!list.length) return;
  const alt = list.map((n) => n.split(" ").map(escapeRe).join("\\s+")).join("|");
  const re = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alt})(?![\p{L}\p{N}])`, "giu");
  let m: RegExpExecArray | null;
  while ((m = re.exec(base)) !== null) {
    out.push({
      kind: "NAME",
      start: m.index,
      end: m.index + m[0].length,
      raw: text.slice(m.index, m.index + m[0].length),
      normalized: normalizeName(m[0]),
    });
  }
}

/**
 * Finds identifiers. Handles (UPI/e-mail) first, then compatibility-digit characters, IFSC, numbers
 * (after exempt spans are set aside), names, and finally every window the guard would refuse that
 * nothing else covers (as ACC). Each stage works on the text with earlier findings masked, so spans
 * never overlap. Spans index the original text.
 */
export function detect(text: string, opts: DetectOptions = {}): Detection[] {
  const norm = normalizeForMatch(text);
  const out: Detection[] = [];
  for (const x of opts.extra ?? []) {
    if (x.end <= x.start || x.start < 0 || x.end > text.length || out.some((d) => d.start < x.end && x.start < d.end)) continue;
    const raw = text.slice(x.start, x.end);
    out.push({ kind: x.kind, start: x.start, end: x.end, raw, normalized: digitsOf(norm.slice(x.start, x.end)) || norm.slice(x.start, x.end) });
  }
  detectHandles(maskSpans(norm, out), text, out);
  let base = maskSpans(norm, out);

  for (const s of compatDigitSpans(text)) {
    if (base.slice(s.start, s.end).includes(MASK)) continue;
    out.push({ kind: "ACC", ...s, raw: text.slice(s.start, s.end), normalized: digitsOf(text.slice(s.start, s.end)) });
  }
  base = maskSpans(norm, out);

  const ifsc: Detection[] = matchAll(new RegExp(IFSC_SRC, "gi"), base).map((s) => ({
    kind: "IFSC" as const,
    ...s,
    raw: text.slice(s.start, s.end),
    normalized: base.slice(s.start, s.end).toUpperCase(),
  }));
  out.push(...ifsc);
  base = maskSpans(base, ifsc);

  const nums: Detection[] = [];
  detectNumbers(norm, maskSpans(base, safeSpans(base)), text, nums);
  out.push(...nums);
  base = maskSpans(base, nums);

  if (opts.names?.length) detectNames(base, text, opts.names, out);
  detectTitledNames(maskSpans(norm, out), text, out);

  // Fixpoint with the guard: masking neighbours can create new word boundaries (the guard sees
  // tokens as non-word separators), new digit windows and, since a token is shorter than what it hides, a
  // keyword closer to a code; so the guard's own checks run on the text as the guard sees it (every span one
  // NUL) until nothing is added.
  for (let added = true; added; ) {
    added = false;
    const c = collapse(norm, out);
    for (const x of shapeSpans(c.s)) {
      const start = c.at[x.start];
      const end = c.at[x.end - 1] + 1;
      const normalized = x.kind === "OTP" ? digitsOf(norm.slice(start, end)) : norm.slice(start, end).toUpperCase();
      out.push({ kind: x.kind, start, end, raw: text.slice(start, end), normalized });
      added = true;
    }
    if (added) continue;
    const masked = maskSpans(norm, out);
    for (const s of matchAll(new RegExp(IFSC_SRC, "gi"), masked)) {
      out.push({
        kind: "IFSC",
        ...s,
        raw: text.slice(s.start, s.end),
        normalized: masked.slice(s.start, s.end).toUpperCase(),
      });
      added = true;
    }
    const probe = maskSpans(norm, out, "T");
    for (const w of flaggedWindows(probe, safeSpans(probe))) {
      out.push({
        kind: "ACC",
        start: w.start,
        end: w.end,
        raw: text.slice(w.start, w.end),
        normalized: digitsOf(norm.slice(w.start, w.end)),
      });
      added = true;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// Tokens produced by tokenize(): [KIND-n]; the counter is short, which keeps a long digit string
// from hiding inside something that merely looks like a token (tokenize escapes token-shaped input).
const TOKEN_MASK_RE = new RegExp(TOKEN_SRC, "g");

/**
 * Last-line guard. Throws without ever echoing the offending value. Stricter than the detector's
 * run rule: refuses 9+ digits in any stretch not interrupted by a letter, any `x@y` handle, any
 * IFSC-shaped string, any compatibility digit character, and any PAN, masked Aadhaar or one-time code
 * (4-8 digits next to OTP / code / kode / PIN / verification, each token counting as one character).
 */
export function assertNoRawIdentifiers(text: string): void {
  if (hasCompatDigit(text)) throw new Error("Raw identifier check failed: compatibility digits present");
  const plain = normalizeForMatch(text);
  // For handle/IFSC checks a token is a non-word separator (as in detect, which masks with NUL);
  // for the digit scan it is a letter, so it resets the count.
  const hnorm = plain.replace(TOKEN_MASK_RE, MASK);
  // the handle check runs with the ignorable marks deleted, not turned into spaces (L-N6): "x\u200E@y" is "x@y"
  const ign = ignorableMask(text);
  const hdel = ign.includes(1) ? dropMarked(plain, ign).replace(TOKEN_MASK_RE, MASK) : hnorm;
  let at = hdel.indexOf("@");
  while (at !== -1) {
    if (at > 0 && LOCAL.test(hdel[at - 1]) && at + 1 < hdel.length && DOMAIN_CH.test(hdel[at + 1])) {
      throw new Error("Raw identifier check failed: handle present");
    }
    at = hdel.indexOf("@", at + 1);
  }
  if (new RegExp(IFSC_SRC, "i").test(hnorm)) throw new Error("Raw identifier check failed: bank code present");
  if (shapeSpans(hnorm).length) throw new Error("Raw identifier check failed: ID number or code present");

  const norm = plain.replace(TOKEN_MASK_RE, "T");
  if (flaggedWindows(norm, safeSpans(norm)).length) {
    throw new Error("Raw identifier check failed: long digit sequence present");
  }
}
