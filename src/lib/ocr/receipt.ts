// Deterministic receipt parser. Works on OCR words (with boxes) and never calls an AI. Identifier
// classification (reference vs account vs UPI handle) goes through the shared detector.
import { detect } from "@/lib/privacy/detect";

export type Bbox = { x0: number; y0: number; x1: number; y1: number };
export type OcrWord = { text: string; bbox: Bbox; conf: number };
export type OcrResult = { text: string; words: OcrWord[] };
export type Country = "IN" | "ID";
// lookalike: the currency sign was a misread glyph (yen/euro read as rupee); treat as "needs your check".
export type Field = { value: string; bbox?: Bbox; conf?: number; lookalike?: true } | null;
type Key = "amount" | "currency" | "time" | "ref" | "payee" | "payer" | "bank";
// `account` (payee account number) and `payeeName` are extras beyond the seven core fields. The payer side:
// `payer` is what the "From" row says (usually a name); `payerName` the same when it is a name; `payerBank` and
// `payerAccount` (often masked, "XXXX4821") come from the plain "Bank ..." row that follows "From" or that carries
// a masked account. `bank` is only ever the receiving side.
export type ReceiptFields = Record<Key | "account" | "payeeName" | "payerName" | "payerBank" | "payerAccount", Field>;

// ---- amounts ----
// OCR often reads the rupee sign as a yen/euro sign; those count as rupee only for Indian receipts.
// The symbol must not be glued to a preceding letter ("Doctors 500", "Corp 5") or a following one.
const CUR_RE = /(?<![A-Za-z])(₹|¥|€|Rs\.?|INR|Rp\.?|IDR)(?![A-Za-z])\s*(\d[\d.,]*\d|\d)/i;
const LOOKALIKE_CONF = 30;

function currencyOf(sym: string): "INR" | "IDR" {
  return /^(rp|idr)/i.test(sym) ? "IDR" : "INR";
}

function normalizeNumber(raw: string): string | null {
  const seps = [...raw.matchAll(/[.,]/g)].map((m) => m.index!);
  let decAt = -1;
  if (seps.length) {
    const last = seps[seps.length - 1];
    const tail = raw.length - last - 1;
    // a trailing 1-2 digit group is a decimal part; a 3-digit group is thousands
    if (tail === 1 || tail === 2) decAt = last;
  }
  const int = (decAt >= 0 ? raw.slice(0, decAt) : raw).replace(/[.,]/g, "");
  const frac = decAt >= 0 ? raw.slice(decAt + 1) : "";
  if (!/^\d+$/.test(int)) return null;
  return frac ? `${int}.${frac}` : int;
}

export type ParsedAmount = { value: string; currency: "INR" | "IDR"; lookalike?: true };

function matchAmount(text: string, country?: Country): { m: RegExpExecArray; parsed: ParsedAmount } | null {
  const m = CUR_RE.exec(text);
  if (!m) return null;
  const lookalike = m[1] === "¥" || m[1] === "€";
  if (lookalike && country !== "IN") return null;
  const value = normalizeNumber(m[2]);
  if (!value) return null;
  return { m, parsed: { value, currency: currencyOf(m[1]), ...(lookalike ? { lookalike: true as const } : {}) } };
}

export function parseAmount(text: string, country?: Country): ParsedAmount | null {
  return matchAmount(text, country)?.parsed ?? null;
}

/** Every currency-tagged amount in `text`, in order (same rules as parseAmount). */
export function parseAmounts(text: string, country?: Country): Array<ParsedAmount & { index: number }> {
  const out: Array<ParsedAmount & { index: number }> = [];
  for (const m of text.matchAll(new RegExp(CUR_RE.source, "gi"))) {
    const r = matchAmount(m[0], country);
    if (r) out.push({ ...r.parsed, index: m.index });
  }
  return out;
}

// ---- lines ----
type Line = { text: string; words: { w: OcrWord; start: number; end: number }[] };

function buildLines(ocr: OcrResult): Line[] {
  const words = (ocr.words ?? []).filter((w) => w && typeof w.text === "string" && w.text.trim() && w.bbox);
  const sorted = [...words].sort((a, b) => a.bbox.y0 + a.bbox.y1 - (b.bbox.y0 + b.bbox.y1));
  const groups: OcrWord[][] = [];
  for (const w of sorted) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const g = groups.find((grp) => {
      const f = grp[0].bbox;
      return cy > f.y0 && cy < f.y1;
    });
    if (g) g.push(w);
    else groups.push([w]);
  }
  groups.sort((a, b) => a[0].bbox.y0 - b[0].bbox.y0);
  return groups.map((g) => {
    g.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    let text = "";
    const ws = g.map((w) => {
      if (text) text += " ";
      const start = text.length;
      text += w.text;
      return { w, start, end: text.length };
    });
    return { text, words: ws };
  });
}

function field(line: Line, start: number, end: number, value: string): Field {
  const hit = line.words.filter((x) => x.start < end && x.end > start);
  if (!hit.length) return { value };
  const bbox = hit.reduce<Bbox>(
    (b, x) => ({
      x0: Math.min(b.x0, x.w.bbox.x0),
      y0: Math.min(b.y0, x.w.bbox.y0),
      x1: Math.max(b.x1, x.w.bbox.x1),
      y1: Math.max(b.y1, x.w.bbox.y1),
    }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
  );
  const conf = hit.reduce((s, x) => s + (Number.isFinite(x.w.conf) ? x.w.conf : 0), 0) / hit.length;
  return { value, bbox, conf };
}

function height(f: Field): number {
  return f?.bbox ? f.bbox.y1 - f.bbox.y0 : 0;
}

// ---- time ----
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number | string, w = 2) => String(n).padStart(w, "0");
const TIME_12 = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp])\.?[Mm]\.?/;
const TIME_NUM = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*(WIB|WITA|WIT))?/;

function offsetFor(country: Country, zone?: string): string {
  if (zone === "WITA") return "+08:00";
  if (zone === "WIT") return "+09:00";
  return country === "IN" ? "+05:30" : "+07:00";
}

function findTime(text: string, country: Country): { start: number; end: number; iso: string } | null {
  let m = TIME_12.exec(text);
  if (m) {
    const mon = MONTHS.indexOf(m[2].toLowerCase());
    let h = Number(m[4]) % 12;
    if (m[7].toLowerCase() === "p") h += 12;
    if (mon >= 0 && Number(m[5]) < 60) {
      const iso = `${m[3]}-${pad(mon + 1)}-${pad(m[1])}T${pad(h)}:${m[5]}:${m[6] ?? "00"}${offsetFor(country)}`;
      return { start: m.index, end: m.index + m[0].length, iso };
    }
  }
  m = TIME_NUM.exec(text);
  if (m && Number(m[1]) <= 31 && Number(m[2]) <= 12 && Number(m[4]) < 24 && Number(m[5]) < 60) {
    const iso = `${m[3]}-${pad(m[2])}-${pad(m[1])}T${pad(m[4])}:${m[5]}:${m[6] ?? "00"}${offsetFor(country, m[7])}`;
    return { start: m.index, end: m.index + m[0].length, iso };
  }
  return null;
}

// ---- labels ----
const PAYEE_RE = /^(?:paid to|sent to|transferred to|to|ke|kepada|penerima)\b[\s:]*(.+)$/i;
const PAYER_RE = /^(?:from|dari|pengirim|debited from)\b[\s:]*(.+)$/i;
const BANK_LABEL_RE = /^(?:bank(?: tujuan| penerima)?|banking)\b[\s:]*(.+)$/i;
const TO_SIDE_BANK = /^bank (?:tujuan|penerima)\b/i;
const MASKED_ACC = /\b[xX*•]{2,}\s?\d{3,4}\b/;
const REF_LABEL = /ref|utr|rrn|transaction|trx|transaksi/i;
const ACC_LABEL = /rek|a\/c|acc|no\./i;
export const KNOWN_BANKS =
  /\b(BCA|BRI|BNI|Mandiri|CIMB Niaga|Permata|HDFC|ICICI|SBI|State Bank of India|Axis|Kotak|Yes Bank|Punjab National Bank|Bank Nusantara)\b/i;

export function parseReceipt(ocr: OcrResult, country: Country): ReceiptFields {
  const out: ReceiptFields = {
    amount: null,
    currency: null,
    time: null,
    ref: null,
    payee: null,
    payer: null,
    bank: null,
    account: null,
    payeeName: null,
    payerName: null,
    payerBank: null,
    payerAccount: null,
  };
  let lines: Line[];
  try {
    lines = buildLines(ocr ?? { text: "", words: [] });
  } catch {
    return out;
  }

  // Amount: the biggest currency-tagged figure (receipts print the headline amount largest).
  let best: Field = null;
  let bestParsed: ParsedAmount | null = null;
  for (const ln of lines) {
    const r = matchAmount(ln.text, country);
    if (!r) continue;
    const f = field(ln, r.m.index, r.m.index + r.m[0].length, r.parsed.value);
    if (!f) continue;
    if (r.parsed.lookalike) {
      f.lookalike = true;
      f.conf = Math.min(f.conf ?? LOOKALIKE_CONF, LOOKALIKE_CONF);
    }
    // a certain amount beats a lookalike one; otherwise the largest print wins
    const better =
      !best ||
      (!!best.lookalike && !f.lookalike) ||
      (!!best.lookalike === !!f.lookalike && height(f) > height(best));
    if (better) {
      best = f;
      bestParsed = r.parsed;
    }
  }
  if (best && bestParsed) {
    out.amount = best;
    out.currency = { value: bestParsed.currency, bbox: best.bbox, conf: best.conf, ...(best.lookalike ? { lookalike: true as const } : {}) };
  }

  const payerLines = new Set<number>();
  let fromAt = -2;
  for (const [i, ln] of lines.entries()) {
    if (!out.time) {
      const t = findTime(ln.text, country);
      if (t) out.time = field(ln, t.start, t.end, t.iso);
    }
    // Identifiers: classify with the shared detector.
    for (const d of detect(ln.text)) {
      if (d.kind === "UPI" && !out.payee) out.payee = field(ln, d.start, d.end, d.normalized);
      else if (d.kind === "REF" || d.kind === "UTR" || d.kind === "ACC") {
        // The detector says "a long number"; the row label says which kind (referensi, UTR, rek, a/c).
        const isRef = d.kind === "REF" || d.kind === "UTR" || REF_LABEL.test(ln.text.slice(0, d.start));
        const isAcc = !isRef && ACC_LABEL.test(ln.text.slice(0, d.start)) && !/x{2,}/i.test(d.raw);
        if (isRef && !out.ref) out.ref = field(ln, d.start, d.end, d.normalized);
        else if (isAcc && !out.account) out.account = field(ln, d.start, d.end, d.normalized);
      }
    }
    let m = PAYEE_RE.exec(ln.text);
    if (m && !out.payeeName) out.payeeName = field(ln, m.index + m[0].length - m[1].length, m.index + m[0].length, m[1].trim());
    m = PAYER_RE.exec(ln.text);
    if (m && !out.payer) {
      const at = m.index + m[0].length - m[1].length;
      out.payer = field(ln, at, m.index + m[0].length, m[1].trim());
      if (!/\d/.test(m[1])) out.payerName = out.payer;
      fromAt = i;
      payerLines.add(i);
    }
    m = BANK_LABEL_RE.exec(ln.text);
    if (m) {
      // "Bank Kotak Mahindra Bank a/c XXXX4821": keep the name, drop the account tail.
      const name = m[1].replace(/\s*(?:a\/c|acct?|account|no\.?|rek).*$/i, "").trim();
      const at = m.index + m[0].indexOf(m[1]);
      const masked = MASKED_ACC.exec(ln.text);
      // the payer's bank: a plain "Bank ..." row right after "From", or one that carries a masked account
      const payerSide = !TO_SIDE_BANK.test(ln.text) && (fromAt === i - 1 || !!masked);
      if (payerSide) {
        payerLines.add(i);
        if (name && !out.payerBank) out.payerBank = field(ln, at, at + name.length, name);
        if (masked && !out.payerAccount) out.payerAccount = field(ln, masked.index, masked.index + masked[0].length, masked[0].replace(/\s/g, ""));
      } else if (name && !out.bank) out.bank = field(ln, at, at + name.length, name);
    }
  }
  if (!out.payee && out.payeeName) out.payee = out.payeeName;
  if (!out.bank) {
    for (const [i, ln] of lines.entries()) {
      if (payerLines.has(i)) continue; // the payer's own bank is never the receiving bank
      const m = KNOWN_BANKS.exec(ln.text);
      if (m) {
        out.bank = field(ln, m.index, m.index + m[0].length, m[0]);
        break;
      }
    }
  }
  return out;
}
