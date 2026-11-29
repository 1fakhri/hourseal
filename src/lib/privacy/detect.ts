// Shared identifier detector. Used for tokenization (before text goes to the AI provider) and,
// later, by the deterministic validators, so both decisions use one parser.
// Pure TypeScript, linear time: no nested or overlapping quantifiers, and the UPI/e-mail
// scan is anchored on '@' with bounded look-around instead of a regex that retries per position.

export type Kind = "UPI" | "IFSC" | "ACC" | "UTR" | "PH" | "NIK" | "EMAIL" | "NAME";

export type Detection = {
  kind: Kind;
  start: number;
  end: number;
  raw: string;
  normalized: string;
};

export type DetectOptions = { names?: string[] };

// A number written with single spaces, dashes or dots between digits. Each repetition consumes
// at least one digit and the separator is disjoint from \d, so matching is linear.
const NUMBER_RUN_SRC = String.raw`\+?\d(?:[ .-]?\d)*`;

const LOCAL = /[A-Za-z0-9._-]/;
const ALPHA = /[A-Za-z]/;
const DOMAIN_CH = /[A-Za-z0-9-]/;
const IFSC_SRC = String.raw`\b[A-Z]{4}0[A-Z0-9]{6}\b`;
const UTR_KEYWORD = /utr|rrn|ref|transaction\s*id/i;
const WINDOW = 20;
const MASK = "\u0000";

function isDomainCh(text: string, i: number): boolean {
  return i < text.length && DOMAIN_CH.test(text[i]);
}

function detectHandles(text: string, out: Detection[]): void {
  let at = text.indexOf("@");
  while (at !== -1) {
    // local part: up to 256 chars backwards
    let s = at;
    while (s > 0 && at - s < 256 && LOCAL.test(text[s - 1])) s--;
    // domain: 2-64 letters
    let e = at + 1;
    while (e < text.length && e - at - 1 < 64 && ALPHA.test(text[e])) e++;
    if (at - s >= 1 && e - at - 1 >= 2) {
      let kind: Kind = "UPI";
      if (text[e] === "." && isDomainCh(text, e + 1)) {
        // a dot followed by more domain labels makes it an e-mail
        kind = "EMAIL";
        let f = e;
        while (isDomainCh(text, f) || (text[f] === "." && isDomainCh(text, f + 1))) f++;
        e = f;
      } else {
        // overlong domain: consume the remaining letters so nothing leaks
        while (e < text.length && ALPHA.test(text[e])) e++;
      }
      if (kind === "UPI" && at - s < 2) {
        // single-character local part is only valid for e-mail
        at = text.indexOf("@", at + 1);
        continue;
      }
      const raw = text.slice(s, e);
      out.push({ kind, start: s, end: e, raw, normalized: raw.toLowerCase() });
      at = text.indexOf("@", e);
    } else {
      at = text.indexOf("@", at + 1);
    }
  }
}

function mask(text: string, spans: Detection[]): string {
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

function classifyNumber(text: string, start: number, end: number, digits: string, plus: boolean): Kind {
  const n = digits.length;
  if (plus) return "PH";
  if (n === 12) {
    const around = text.slice(Math.max(0, start - WINDOW), start) + " " + text.slice(end, end + WINDOW);
    if (UTR_KEYWORD.test(around)) return "UTR";
  }
  if (n === 16) return "NIK";
  if (n >= 10 && n <= 13 && digits.startsWith("08")) return "PH";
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

function detectNumbers(text: string, masked: string, out: Detection[]): void {
  const re = new RegExp(NUMBER_RUN_SRC, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const raw = m[0];
    if (digitCount(raw) < 9) continue;
    const start = m.index;
    const end = start + raw.length;
    const plus = raw.charCodeAt(0) === 43;
    const digits = raw.replace(/\D/g, "");
    const kind = classifyNumber(text, start, end, digits, plus);
    out.push({ kind, start, end, raw: text.slice(start, end), normalized: plus ? "+" + digits : digits });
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

function detectNames(masked: string, names: string[], out: Detection[]): void {
  const list = expandNames(names);
  if (!list.length) return;
  const alt = list.map((n) => n.split(" ").map(escapeRe).join("\\s+")).join("|");
  const re = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alt})(?![\p{L}\p{N}])`, "giu");
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    out.push({
      kind: "NAME",
      start: m.index,
      end: m.index + m[0].length,
      raw: m[0],
      normalized: normalizeName(m[0]),
    });
  }
}

/**
 * Finds identifiers. Handles (UPI/e-mail) are found first, then IFSC, then numbers, then names,
 * each on the text with earlier findings masked, so spans never overlap and a higher-priority
 * span always wins.
 */
export function detect(text: string, opts: DetectOptions = {}): Detection[] {
  const out: Detection[] = [];
  const handles: Detection[] = [];
  detectHandles(text, handles);
  out.push(...handles);
  let masked = mask(text, handles);

  const ifsc: Detection[] = [];
  const ifscRe = new RegExp(IFSC_SRC, "g");
  let m: RegExpExecArray | null;
  while ((m = ifscRe.exec(masked)) !== null) {
    ifsc.push({ kind: "IFSC", start: m.index, end: m.index + m[0].length, raw: m[0], normalized: m[0] });
  }
  out.push(...ifsc);
  masked = mask(masked, ifsc);

  const nums: Detection[] = [];
  detectNumbers(text, masked, nums);
  out.push(...nums);
  masked = mask(masked, nums);

  if (opts.names?.length) detectNames(masked, opts.names, out);
  return out.sort((a, b) => a.start - b.start);
}

/** Last-line guard. Throws without ever echoing the offending value. */
export function assertNoRawIdentifiers(text: string): void {
  const re = new RegExp(NUMBER_RUN_SRC, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (digitCount(m[0]) >= 9) throw new Error("Raw identifier check failed: long digit sequence present");
  }
  let at = text.indexOf("@");
  while (at !== -1) {
    if (at > 0 && LOCAL.test(text[at - 1]) && at + 1 < text.length && ALPHA.test(text[at + 1])) {
      throw new Error("Raw identifier check failed: handle present");
    }
    at = text.indexOf("@", at + 1);
  }
}
