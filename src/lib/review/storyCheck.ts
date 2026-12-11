// The story's payment destinations against the receipts (U8 item 2, mock-judge round 1). The India story said the money
// went "using account 50100482916375", an account the scammer only asked for; the receipt shows a UPI ID. Code catches
// it, as it catches ₹49,999 vs ₹50,000: every sentence where the victim transferred / sent / paid to an identifier is
// compared with the payee on the confirmed receipts. It only flags (the story card asks the user to edit or keep the
// text): it never changes pairing or values, and a model's text never decides anything (security gate 2, H-1).
// Conservative: a missed flag beats a false alarm on a correct story. Works on the tokens, before detokenizing.
import { digitsOf } from "@/lib/privacy/detect";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { TOKEN_SRC } from "@/lib/privacy/tokens";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import type { ReviewField } from "./buildFields";
import { reportTexts, type ReviewInputs, type ReviewState } from "./model";

export type StoryFlag = { key: "scam.narrative" | "scam.timeline"; said: string; paid: string[] };

// the victim as the subject, then a past-tense transfer: "I (then) transferred", "Saya (sudah) mentransfer", "Sudah saya
// transfer". "asked me to transfer" has no past tense (English), and "Saya diminta mentransfer" no verb right after saya
const SUBJECT = String.raw`\b(?:I|we|the victim|saya|aku|kami|korban)`;
const ADVERB = String.raw`(?:\s+(?:have|had|then|also|finally|immediately|just|quickly|eventually|later|again|already|sudah|telah|lalu|kemudian|akhirnya|pun|langsung|segera|juga|lagi|baru))*`;
const VERB = String.raw`\s+(?:(transferred|paid|deposited|made\s+(?:a|the|another)\s+(?:payment|transfer)|mentransfer(?:kan)?|membayar(?:kan)?|melakukan\s+(?:transfer|pembayaran)|transfer)|(sent|mengirim(?:kan)?))\b`;
const CLAIM = new RegExp(SUBJECT + ADVERB + VERB, "gi");
// "Pelaku meminta saya mentransfer…": saya is the object of a request, not the one who paid
const ASKED = /\b(?:meminta|menyuruh|memerintahkan|mendesak|memaksa|minta|agar|supaya|untuk|suruh|disuruh|diminta|membujuk|asked|told|instructed|wanted|ordered|urged|forced|pressured|demanded|made)\b/i;
// where a clause ends: a sentence end, or a conjunction that starts another clause
const BEFORE = /[;!?\n,]|\.(?=\s)/g;
const AFTER = /[;!?\n]|\.(?=\s|$)|,?\s+(?:and|but|then|after|before|when|while|because|so|until|dan|lalu|kemudian|tetapi|namun|setelah|sebelum|karena|sehingga|hingga)\b/i;
// "sent" and "mengirim" are a payment only with money in the clause (not "I sent my number"): a currency, a money word,
// or digits grouped as the app writes an amount ("49,999", "2,40,000", "2.500.000"). A time ("10:30", "21.42") or a
// date ("20 November") is not money (U8 fix round 1)
const MONEY = /₹|\bRs\b|\bINR\b|\bRp\b|\bIDR\b|\bmoney\b|\bsavings\b|\buang\b|\bdana\b|\b\d{1,3}(?:[.,]\d{2})*[.,]\d{3}\b/i;
// a token whose kind can receive money: a UPI ID, an account, a phone number (never a reference or a name)
const TOKENS = new RegExp(TOKEN_SRC, "g");
const DEST_KINDS = new Set(["UPI", "ACC", "PH"]);
const PREP = /\b(?:to|into|towards|ke|kepada|from|dari)\b/gi;
const TOKEN = new RegExp(TOKEN_SRC);

const MASK = /[xX*•]/;
const MASKED = /^(?=.*[xX*•])(?=.*\d)[\dxX*•\s-]+$/;
/**
 * A partly masked number ("50100XXXXX6375", "XXXX4821") against a full one: only the digits it shows, in place when
 * both are as long, else its trailing visible digits. Too few of them to tell (under 3) counts as the same: never a
 * flag against a value we can't read (U8 fix round 1).
 */
function maskedSame(masked: string, other: string): boolean {
  const m = masked.replace(/[\s-]/g, "");
  const d = digitsOf(other);
  if (m.length === d.length) return [...m].every((c, i) => MASK.test(c) || c === d[i]);
  const tail = /\d+$/.exec(m)?.[0] ?? "";
  return tail.length < 3 || d.endsWith(tail);
}

/** Two identifiers are the same: a UPI ID by its text, a number by its digits (spaces, dashes and +91 aside). */
function same(a: string, b: string): boolean {
  if (a.includes("@") || b.includes("@")) return a.trim().toLowerCase() === b.trim().toLowerCase();
  if (MASKED.test(a.trim())) return maskedSame(a.trim(), b);
  if (MASKED.test(b.trim())) return maskedSame(b.trim(), a);
  const [da, db] = [digitsOf(a).replace(/^0+/, ""), digitsOf(b).replace(/^0+/, "")];
  // a phone number with or without its country code (+91, +62)
  if (da.length >= 6 && db.length >= 6) return da === db || (Math.abs(da.length - db.length) <= 3 && (da.endsWith(db) || db.endsWith(da)));
  return a.replace(/\s/g, "").toLowerCase() === b.replace(/\s/g, "").toLowerCase();
}

/**
 * The identifiers a tokenized text says the victim's money went to, where no paid identifier is among them (their real
 * values, once each). `own`: the victim's own identifiers (the receipt's payer side), never a destination.
 */
export function wrongPaidTo(text: string, o: { paid: string[]; own?: string[]; map: TokenMap }): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(CLAIM)) {
    const start = m.index;
    const pre = text.slice(0, start);
    const from = Math.max(...[...pre.matchAll(BEFORE)].map((b) => b.index + b[0].length), 0);
    if (ASKED.test(pre.slice(from))) continue;
    const rest = text.slice(start + m[0].length);
    const end = rest.search(AFTER);
    const clause = end < 0 ? rest : rest.slice(0, end);
    // a token's counter is not money ("[PH-12]")
    if (m[2] && !MONEY.test(clause.replace(TOKENS, " "))) continue;
    const named: string[] = [];
    for (const d of clause.matchAll(TOKENS)) {
      const e = o.map.get(d[0]);
      if (!e || !DEST_KINDS.has(e.kind)) continue;
      const value = e.value;
      // the last preposition before it: "from my account [ACC-9]" is where the money came from
      const preps = [...clause.slice(0, d.index).matchAll(PREP)];
      if (/^(?:from|dari)$/i.test(preps.at(-1)?.[0] ?? "")) continue;
      if (o.own?.some((v) => same(v, value))) continue;
      named.push(value);
    }
    // a clause that names a paid identifier is right, whatever else it names beside it
    if (named.some((v) => o.paid.some((p) => same(p, v)))) continue;
    for (const v of named) if (!out.includes(v)) out.push(v);
  }
  return out;
}

type RF = NonNullable<ReceiptFields[keyof ReceiptFields]>;
const isIdentifier = (v: string) => !TOKEN.test(v) && (v.includes("@") || digitsOf(v).length >= 6);

/**
 * The story card's notes: the AI's story (unless it is the user's own words) and the AI's chronology lines, against the
 * payees on the receipts that back the payments. Nothing in the rules fallback (the user writes the story, the
 * chronology quotes the chat), and nothing when a kept payment has no receipt (it may have gone anywhere the chat says).
 */
export function storyPaidToFlags(inputs: ReviewInputs, state: ReviewState, fields: ReviewField[]): StoryFlag[] {
  const { x } = inputs;
  if (x.provider === "rules") return [];
  const pays = fields.filter((f) => f.key === "payment.amount" && !f.undecided);
  const files = [...new Set(pays.flatMap((f) => (f.source.kind === "receipt" ? [f.source.fileId] : [])))];
  if (!files.length || pays.some((f) => f.source.kind !== "receipt")) return [];
  // the receipts as the user corrected them
  const value = (fileId: string, k: keyof ReceiptFields): string | undefined => {
    const o = state.overrides.findLast((y) => y.t === "receipt" && y.fileId === fileId && y.key === k);
    const f: RF | null | undefined = inputs.receipts.find((r) => r.fileId === fileId)?.fields[k];
    return (o && o.t === "receipt" ? o.value : f?.value)?.trim() || undefined;
  };
  // every identifier a receipt shows for the payee (its UPI ID and its account) is where the money went (U8 fix round
  // 1); the note names one per receipt
  const ids = files.map((id) => [value(id, "payee"), value(id, "account")].filter((s): s is string => !!s && isIdentifier(s)));
  const accepted = ids.flat();
  const paid = ids.flatMap((v) => v.slice(0, 1));
  if (!paid.length) return [];
  const own = files.flatMap((id) => [value(id, "payer"), value(id, "payerAccount")].filter((s): s is string => !!s));
  const map: TokenMap = new Map(inputs.map);
  for (const o of state.overrides) if (o.t === "token" && map.has(o.token)) map.set(o.token, { ...map.get(o.token)!, value: o.value });

  const out: StoryFlag[] = [];
  const check = (key: StoryFlag["key"], text: string, shown: ReviewField | undefined) => {
    // only what the card shows: a value the display filter took out is not in the story the user reads
    if (shown) for (const said of wrongPaidTo(text, { paid: accepted, own, map })) if (shown.value.includes(said)) out.push({ key, said, paid });
  };
  // only the text that goes in the report: an Indonesian case's English text the language gate dropped is in no letter
  const texts = reportTexts(inputs);
  const story = fields.find((f) => f.key === "scam.narrative");
  if (!story?.ownWords) check("scam.narrative", texts.narrative, story);
  check(
    "scam.timeline",
    texts.timeline
      .filter((e) => !e.quoted)
      .map((e) => e.summary)
      .join("\n"),
    fields.find((f) => f.key === "scam.timeline"),
  );
  return out;
}
