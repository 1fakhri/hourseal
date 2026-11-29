// Shared identifier detector. Used for tokenization (before text goes to the AI provider) and,
// later, by the deterministic validators, so both decisions use one parser.
// Pure TypeScript, linear time: no nested or overlapping quantifiers, the separator class is
// disjoint from \d, and the handle scan is anchored on '@' with bounded look-around.
//
// Matching runs on a position-preserving normalized copy of the text (same UTF-16 length), so all
// spans index into the ORIGINAL text and raw values are sliced from it.

export type Kind = "UPI" | "IFSC" | "ACC" | "UTR" | "PH" | "NIK" | "EMAIL" | "NAME";

export type Detection = {
  kind: Kind;
  start: number;
  end: number;
  raw: string;
  normalized: string;
};

export type DetectOptions = { names?: string[] };

// Digits with at most 2 separator chars between them. Each repetition consumes one digit and the
// separator class is disjoint from \d, so matching is linear.
const NUMBER_RUN_SRC = String.raw`\+?\d(?:[ .\-/()_,]{0,2}\d)*`;
const SEP = String.raw`[ .\-/()_,]`;

const LOCAL = /[A-Za-z0-9._-]/;
const DOMAIN_CH = /[A-Za-z0-9-]/;
const IFSC_SRC = String.raw`\b[A-Z]{4}0[A-Z0-9]{6}\b`;
const UTR_KEYWORD = /utr|rrn|ref|transaction\s*id/i;
const ACC_KEYWORD = /a\/c|acct|account|rek/i;
const WINDOW = 20;
const MASK = "\u0000";

// Currency amounts (grouped thousands, incl. Indian 1,49,999) are not identifiers.
const CURRENCY_SRC = String.raw`(?<![A-Za-z])(?:Rp|IDR|Rs\.?|₹|INR)\s?(?:\d{1,3}(?:[.,]\d{3})+|\d{1,3}(?:,\d{2})*,\d{3})(?:[.,]\d{1,2})?(?![.,]?\d)`;
// Dates (dd.mm.yyyy, dd/mm/yyyy, dd-mm-yyyy, yyyy-mm-dd) with an optional time. Separators are required.
const DATETIME_SRC =
  String.raw`(?<!\d${SEP}{0,2})(?:(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d\d|(?:19|20)\d\d-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01]))` +
  String.raw`(?:(?: |, )(?:[01]?\d|2[0-3])[.:][0-5]\d(?:[.:][0-5]\d)?)?(?!${SEP}{0,2}\d)`;

const WS_LIKE = /[\s​-‍⁠﻿­]/;

function digitValue(cp: number): number {
  let z = cp;
  let k = 0;
  while (k < 60 && /\p{Nd}/u.test(String.fromCodePoint(z - 1))) {
    z--;
    k++;
  }
  return (cp - z) % 10;
}

/**
 * Position-preserving normalization (output has the same length as the input): NFKC where it keeps
 * the length, Unicode digits -> ASCII digits, all whitespace and zero-width characters -> a space.
 */
export function normalizeForMatch(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) return text.replace(/[\t-\r]/g, " ");
  const out: string[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 128) {
      out.push(cp >= 9 && cp <= 13 ? " " : ch);
    } else if (WS_LIKE.test(ch)) {
      out.push(" ".repeat(ch.length));
    } else if (/\p{Nd}/u.test(ch)) {
      out.push(String(digitValue(cp)) + ".".repeat(ch.length - 1));
    } else {
      const n = ch.normalize("NFKC");
      out.push(n.length === ch.length ? (WS_LIKE.test(n) ? " ".repeat(n.length) : n) : ch);
    }
  }
  return out.join("");
}

function maskSpans(text: string, spans: Array<{ start: number; end: number }>): string {
  if (!spans.length) return text;
  const parts: string[] = [];
  let p = 0;
  for (const d of [...spans].sort((a, b) => a.start - b.start)) {
    if (d.start < p) continue;
    parts.push(text.slice(p, d.start), MASK.repeat(d.end - d.start));
    p = d.end;
  }
  parts.push(text.slice(p));
  return parts.join("");
}

function matchSpans(re: RegExp, text: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ start: m.index, end: m.index + m[0].length });
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

/** Shared by detect and the guard: blanks out currency amounts and dates/times (not identifiers). */
export function maskSafeDateTime(norm: string): string {
  const cur = matchSpans(new RegExp(CURRENCY_SRC, "gi"), norm);
  const m1 = maskSpans(norm, cur);
  return maskSpans(m1, matchSpans(new RegExp(DATETIME_SRC, "g"), m1));
}

function detectHandles(norm: string, text: string, out: Detection[]): void {
  let at = norm.indexOf("@");
  while (at !== -1) {
    let s = at;
    while (s > 0 && at - s < 256 && LOCAL.test(norm[s - 1])) s--;
    let e = at + 1;
    while (e < norm.length && e - at - 1 < 253 && DOMAIN_CH.test(norm[e])) e++;
    if (at - s >= 1 && e - at - 1 >= 1) {
      let kind: Kind = "UPI";
      // a dot followed by more domain labels makes it an e-mail
      while (norm[e] === "." && e + 1 < norm.length && DOMAIN_CH.test(norm[e + 1]) && e < at + 253) {
        kind = "EMAIL";
        e++;
        while (e < norm.length && e < at + 253 && DOMAIN_CH.test(norm[e])) e++;
      }
      const raw = text.slice(s, e);
      out.push({ kind, start: s, end: e, raw, normalized: norm.slice(s, e).toLowerCase() });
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
  if (n === 12 && UTR_KEYWORD.test(around)) return "UTR";
  if (n === 16) return "NIK";
  if (n >= 10 && n <= 13 && digits.startsWith("08")) return "PH";
  if (n === 10 && /[6-9]/.test(digits[0]) && !ACC_KEYWORD.test(around)) return "PH";
  if (n === 12 && /^91[6-9]/.test(digits)) return "PH";
  return "ACC";
}

function digitCount(s: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) count++;
  }
  return count;
}

function detectNumbers(norm: string, base: string, text: string, out: Detection[]): void {
  const re = new RegExp(NUMBER_RUN_SRC, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(base)) !== null) {
    const raw = m[0];
    if (digitCount(raw) < 9) continue;
    const start = m.index;
    let end = start + raw.length;
    // never end between the two halves of a surrogate pair (astral digits)
    const last = text.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end++;
    const plus = raw.charCodeAt(0) === 43;
    const digits = raw.replace(/\D/g, "");
    out.push({
      kind: classifyNumber(norm, start, end, digits, plus),
      start,
      end,
      raw: text.slice(start, end),
      normalized: plus ? "+" + digits : digits,
    });
  }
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
 * Finds identifiers. Handles (UPI/e-mail) first, then IFSC, then numbers (after currency and
 * date/time spans are set aside), then names, each on the text with earlier findings masked, so
 * spans never overlap and a higher-priority span always wins. Spans index the original text.
 */
export function detect(text: string, opts: DetectOptions = {}): Detection[] {
  const norm = normalizeForMatch(text);
  const out: Detection[] = [];
  detectHandles(norm, text, out);
  let base = maskSpans(norm, out);

  const ifsc: Detection[] = [];
  for (const s of matchSpans(new RegExp(IFSC_SRC, "gi"), base)) {
    ifsc.push({
      kind: "IFSC",
      start: s.start,
      end: s.end,
      raw: text.slice(s.start, s.end),
      normalized: base.slice(s.start, s.end).toUpperCase(),
    });
  }
  out.push(...ifsc);
  base = maskSpans(base, ifsc);

  const nums: Detection[] = [];
  detectNumbers(norm, maskSafeDateTime(base), text, nums);
  out.push(...nums);
  base = maskSpans(base, nums);

  if (opts.names?.length) detectNames(base, text, opts.names, out);
  return out.sort((a, b) => a.start - b.start);
}

// Tokens produced by tokenize(): [KIND-n]; the counter is short, which keeps a long digit string
// from hiding inside something that merely looks like a token.
const TOKEN_MASK_RE = /\[(?:UPI|IFSC|ACC|UTR|PH|NIK|EMAIL|NAME)-\d{1,6}\]/g;

/**
 * Last-line guard. Throws without ever echoing the offending value. Stricter than the detector:
 * any stretch of text not interrupted by a letter that holds 9+ digits (separators and punctuation
 * allowed) is refused, as is any `x@y` handle or IFSC-shaped string.
 */
export function assertNoRawIdentifiers(text: string): void {
  const norm = normalizeForMatch(text).replace(TOKEN_MASK_RE, "T");

  let at = norm.indexOf("@");
  while (at !== -1) {
    if (at > 0 && LOCAL.test(norm[at - 1]) && at + 1 < norm.length && DOMAIN_CH.test(norm[at + 1])) {
      throw new Error("Raw identifier check failed: handle present");
    }
    at = norm.indexOf("@", at + 1);
  }
  if (new RegExp(IFSC_SRC, "i").test(norm)) {
    throw new Error("Raw identifier check failed: bank code present");
  }

  const safe = maskSafeDateTime(norm);
  let count = 0;
  for (let i = 0; i < safe.length; i++) {
    const c = safe.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (++count >= 9) throw new Error("Raw identifier check failed: long digit sequence present");
    } else if (c === 0 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c > 127 && /\p{L}/u.test(safe[i]))) {
      count = 0;
    }
  }
}
