// Deterministic extraction (provider "rules"): the last fallback when every AI provider fails.
// Works only on the tokenized request, so it can only ever cite tokens and ids from the input.
import { parseAmounts } from "@/lib/ocr/receipt";
import { parseChatLines, type ChatLine } from "./prompt";
import { quoteSafe } from "./sanitize";
import { kindOf, PAID_RE, suspectPolicy, tokensIn } from "./roles";
import { MAX_SUSPECTS, rankSuspects } from "./rank";
import {
  ModelOutput,
  TOKEN_SRC,
  type ExtractionInput,
  ExtractionResult,
  MAX_AMOUNT_CHOICES,
  MAX_RULE_PAYMENTS,
  type ReceiptKey,
  type RulePayment,
  type ScamType,
} from "./schema";

type Payment = RulePayment;
type Suspect = ModelOutput["suspects"][number];

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
const isToken = (s: string | undefined): s is string => !!s && new RegExp(`^${TOKEN_SRC}$`).test(s);
const ASK_RE = /\b(?:transfer|send|pay|kirim|bayar|tf)\b/i;
/**
 * A message that asks for money: a request verb, or a charge named as one ("The penalty is Rs 2,40,000", "Denda Rp
 * 750.000"). An amount the chat gives as something else (the fake "suspicious transaction" on the card, a seized
 * parcel's value) is not one, and is never offered as what the victim sent (U6 item 7).
 */
const DEMAND_RE =
  /\b(?:transfer\w*|send|pay|payment|kirim\w*|bayar\w*|tf|setor\w*|deposit|fees?|charges?|penalty|fine|tax|biaya|denda|pajak|tagihan|tebusan)\b/i;
// An ACC token counts as a suspect account only next to account/bank words (an FIR or case number
// can be tokenized as ACC too).
const ACC_CONTEXT =
  /\b(?:account|a\/c|acct|acc|rekening|rek|bank|bca|bri|bni|mandiri|cimb|permata|hdfc|icici|sbi|axis|kotak)\b/i;

const SCAM_RULES: Array<[ScamType, RegExp]> = [
  ["digital_arrest", /digital arrest|cyber ?cell|\bcbi\b|narcotic|money laundering|arrest|polisi|penangkapan|ditangkap/i],
  ["fake_courier", /courier|parcel|fedex|dhl|customs|paket|kurir|bea cukai/i],
  ["fake_bank_cs", /customer service|\bcs bank\b|\botp\b|kyc|kartu kredit|credit card|blokir|blocked|bank (?:officer|executive)/i],
  ["investment", /invest|trading|crypto|profit|return[s]? of|saham|forex/i],
  ["job_task", /part[- ]time|task|like and|youtube|review job|lowongan|kerja (?:online|paruh)|komisi/i],
  ["loan_app", /\bloan\b|pinjaman|pinjol|emi\b|repayment/i],
  ["family_impersonation", /\b(?:mom|mum|dad|papa|mama|beta|bunda|ayah|ibu)\b.{0,40}\bnew number\b|nomor baru|ganti nomor|this is your (?:son|daughter)/i],
  ["marketplace", /olx|marketplace|tokopedia|shopee|\bcod\b|buyer|seller|pembeli|penjual/i],
];

const TACTIC: Record<ScamType, string> = {
  digital_arrest: "Posed as police or officials, claimed a criminal case and demanded money under threat of arrest.",
  fake_bank_cs: "Posed as bank customer service and asked for codes or a transfer to 'secure' the account.",
  fake_courier: "Claimed a parcel problem and demanded fees or a transfer to release it.",
  investment: "Promised investment returns and asked for deposits.",
  job_task: "Offered paid online tasks, then required deposits to unlock earnings.",
  loan_app: "Offered or chased a loan and demanded fees or repayments.",
  family_impersonation: "Pretended to be a family member on a new number and asked for money.",
  marketplace: "Posed as a buyer or seller and moved the payment outside the marketplace.",
  other: "Persuaded me to transfer money.",
};

function scamTypeOf(text: string): ScamType {
  for (const [type, re] of SCAM_RULES) if (re.test(text)) return type;
  return "other";
}

function isSuspectAcc(text: string, token: string): boolean {
  for (const m of text.matchAll(TOKEN_G)) {
    if (m[0] !== token) continue;
    const lineStart = text.lastIndexOf("\n", m.index) + 1;
    if (ACC_CONTEXT.test(text.slice(Math.max(lineStart, m.index - 40), m.index))) return true;
  }
  return false;
}

/**
 * A message on one line, at most `max` characters. A longer one is cut at the last space that fits (never inside a word
 * or a token) and ends with "…", which the quote keeps (U6 item 6: the chronology read "…Any violatio”").
 */
function oneLine(text: string, max = 200): string {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s || "(empty message)";
  const head = s.slice(0, max); // one more than fits with the "…": a space there means the word before it is whole
  const at = head.lastIndexOf(" ");
  // a single word longer than the line (no space at all): cut it, as the last resort; toWellFormed: inside a pair
  const cut = at > 0 ? head.slice(0, at) : s.slice(0, max - 1);
  return (cut.replace(/[\s,;:\-]+$/, "") + "…").toWellFormed();
}

const sameAmount = (a: string, b: string) => Number(a) === Number(b);

export function rulesExtract(input: ExtractionInput): ExtractionResult {
  const msgs = parseChatLines(input.chat);
  const people = msgs.filter((m) => !m.system);
  const country = input.country === "id" ? "IDR" : "INR";
  const amountsOf = (m: ChatLine) => parseAmounts(m.text, input.country === "id" ? "ID" : "IN");

  const paidMsgs = people.filter((m) => PAID_RE.test(m.text));
  // Same policy as the model output check: excluded tokens are never a destination or a suspect;
  // tokens the victim introduced are kept and marked needsReview.
  const { victim, exclude: own, review } = suspectPolicy(msgs, input);
  const actorOf = (m: ChatLine): "victim" | "scammer" | "other" =>
    m.system || victim === undefined ? "other" : m.sender === victim ? "victim" : "scammer";

  // ---- payments from the chat ----
  // Each victim "paid" message is a payment; the review never settles its amount silently when the message itself does
  // not state it (security review gate 2, H-1, S2b): a borrowed amount is marked and asked, and a second amount the same
  // message names is its own payment, asked.
  const payments: Payment[] = [];
  const victimMsgs = victim === undefined ? [] : paidMsgs.filter((m) => m.sender === victim);
  const centsOf = (v: string) => Math.round(Number(v) * 100);
  const distinct = (xs: ReturnType<typeof amountsOf>) =>
    xs.filter((a, i) => xs.findIndex((b) => b.currency === a.currency && centsOf(b.value) === centsOf(a.value)) === i);
  let chatPayments = 0;
  victimMsgs.forEach((paid, k) => {
    const at = msgs.indexOf(paid);
    let amounts = distinct(amountsOf(paid));
    let source: ChatLine | undefined;
    let choices: string[] | undefined;
    if (!amounts.length) {
      // "Sudah saya transfer." — the amount is in the latest request before it.
      source = msgs
        .slice(0, at)
        .reverse()
        .find((m) => actorOf(m) === "scammer" && ASK_RE.test(m.text) && amountsOf(m).length);
      amounts = source ? amountsOf(source) : [];
      if (amounts.length) {
        // what the victim may have sent: every amount that request names and every amount any scammer message that
        // asks for money names since the victim's previous payment, in the borrowed amount's currency, largest first so a large real amount
        // is never crowded out by small ones (re-check X2)
        const from = k > 0 ? msgs.indexOf(victimMsgs[k - 1]) + 1 : 0;
        const named = msgs.slice(from, at).filter((m) => m !== source && actorOf(m) === "scammer" && DEMAND_RE.test(m.text));
        const all = distinct([...amounts, ...named.flatMap(amountsOf)].filter((a) => a.currency === amounts[0].currency));
        choices = all
          .sort((a, b) => centsOf(b.value) - centsOf(a.value))
          .map((a) => a.value)
          .slice(0, MAX_AMOUNT_CHOICES);
      }
    }
    if (!amounts.length) return;
    const before = msgs.slice(0, at).reverse();
    const dest =
      [paid, ...(source ? [source] : []), ...before.filter((m) => actorOf(m) === "scammer")]
        .flatMap((m) =>
          tokensIn(m.text).filter(
            (t) => !own.has(t) && (kindOf(t) === "UPI" || ((kindOf(t) === "ACC" || kindOf(t) === "CASE") && (m === paid || isSuspectAcc(m.text, t)))),
          ),
        )
        .at(0);
    const ref = tokensIn(paid.text).find((t) => kindOf(t) === "REF" || kindOf(t) === "UTR");
    chatPayments++;
    if (payments.length >= MAX_RULE_PAYMENTS) return;
    const a = amounts[0];
    payments.push({
      amount: a.value,
      currency: a.currency,
      at: paid.at,
      ...(dest ? { toToken: dest } : {}),
      ...(ref ? { refToken: ref } : {}),
      sourceIds: source ? [source.id, paid.id] : [paid.id],
      ...(source ? { amountBorrowed: true as const, amountChoices: choices! } : {}),
    });
    // the victim's own message names more amounts ("₹20,000 and then ₹5,000 more"): each is a payment of its own
    if (!source)
      amounts.slice(1, 20).forEach((b, i) => {
        chatPayments++;
        if (payments.length >= MAX_RULE_PAYMENTS) return;
        payments.push({ amount: b.value, currency: b.currency, at: paid.at, ...(dest ? { toToken: dest } : {}), sourceIds: [paid.id], part: i + 1 });
      });
  });

  // ---- payment from the receipt ----
  const r = input.receipt;
  const receiptIds = (...keys: ReceiptKey[]) => keys.filter((k) => r[k]?.trim()).map((k) => `receipt.${k}`);
  if (r.amount) {
    const amount = /^\d{1,13}(?:\.\d{1,2})?$/.test(r.amount.trim())
      ? r.amount.trim()
      : parseAmounts(r.amount, input.country === "id" ? "ID" : "IN")[0]?.value;
    if (amount) {
      const currency = r.currency === "INR" || r.currency === "IDR" ? r.currency : country;
      const to = [r.payee, r.account].find((t) => isToken(t) && !own.has(t) && ["UPI", "ACC", "PH", "CASE"].includes(kindOf(t)));
      const ref = isToken(r.ref) && ["REF", "UTR", "ACC"].includes(kindOf(r.ref)) ? r.ref : undefined;
      const ids = receiptIds("amount", "currency", "time", "ref", "payee", "account");
      // never a borrowed payment: its amount is the scammer's figure, which can be set to the receipt's (re-check X1)
      const same = payments.find((p) => !p.amountBorrowed && sameAmount(p.amount, amount) && p.currency === currency);
      if (same) {
        same.sourceIds = [...same.sourceIds, ...ids];
        if (!same.toToken && to) same.toToken = to;
        if (!same.refToken && ref) same.refToken = ref;
      } else {
        payments.push({
          amount,
          currency,
          ...(r.time?.trim() ? { at: r.time.trim() } : {}),
          ...(to ? { toToken: to } : {}),
          ...(ref ? { refToken: ref } : {}),
          sourceIds: ids,
        });
      }
    }
  }

  // ---- suspects ----
  const suspects = new Map<string, Suspect>();
  // unsure: an account with no account or bank word before it (it may be a case or FIR number, or the scammer may
  // have called their account one): listed for the user to check, never dropped
  const unsureAcc = new Set<string>();
  const addSuspect = (token: string, id: string, unsure = false) => {
    const kind = kindOf(token) as Suspect["kind"];
    if (!["UPI", "ACC", "PH", "NAME", "CASE"].includes(kind) || own.has(token)) return;
    const s = suspects.get(token);
    if (unsure && !s) unsureAcc.add(token);
    if (!unsure) unsureAcc.delete(token);
    if (!s) suspects.set(token, { token, kind, sourceIds: [id] });
    else if (!s.sourceIds.includes(id) && s.sourceIds.length < 20) s.sourceIds.push(id);
  };
  // Victim messages count too ("I paid [UPI-1]" may be the only mention of the scammer's UPI);
  // only the victim's own sender name is skipped.
  for (const m of msgs) {
    const fromVictim = actorOf(m) === "victim";
    if (!m.system && !fromVictim && isToken(m.sender) && victim !== undefined) addSuspect(m.sender, m.id);
    for (const t of tokensIn(m.text)) {
      const k = kindOf(t);
      if (k === "NAME") continue; // names in the text may be anyone, including the victim
      addSuspect(t, m.id, k === "CASE" || (k === "ACC" && !isSuspectAcc(m.text, t)));
    }
  }
  for (const key of ["payee", "account", "payeeName"] as const) {
    const t = r[key]?.trim();
    if (isToken(t)) addSuspect(t, `receipt.${key}`);
  }

  // ---- timeline, type, narrative ----
  // each line says who wrote it (security review gate 2, L-N1): the chronology goes into letters in the victim's voice,
  // so a scammer's sentence must never read as theirs. Structural: the summary is the message body alone (allowlisted,
  // quoteSafe), `quoted` marks it as a quote and `by` holds the sender's token; the renderer writes "I wrote" (the
  // victim), "[NAME-1] wrote" (a sender, restored to the name on the phone) or "They wrote", and the quote marks
  const timeline = people.slice(0, 80).map((m) => ({
    at: m.at,
    actor: actorOf(m),
    summary: oneLine(quoteSafe(m.text)),
    sourceIds: [m.id],
    quoted: true as const,
    ...(actorOf(m) !== "victim" && isToken(m.sender) ? { by: m.sender } : {}),
  }));
  const scamType = scamTypeOf(msgs.map((m) => m.text).join("\n"));
  const list = suspects.size ? [...suspects.keys()].slice(0, 8).join(", ") : "no identifiable accounts";
  const paidList = payments.length
    ? payments.map((p) => `${p.currency} ${p.amount}${p.toToken ? ` to ${p.toToken}` : ""}${p.at ? ` (${p.at})` : ""}`).join("; ")
    : "no payment could be identified automatically";
  const first = people[0]?.at;
  const narrative = [
    first ? `On ${first.slice(0, 10)} I was contacted on WhatsApp.` : "I was contacted and persuaded to pay.",
    `${TACTIC[scamType]}`,
    `Payments: ${paidList}.`,
    `Details used by the other side: ${list}.`,
    "This summary was produced by automatic rules because the AI was unavailable; please check every detail.",
  ].join(" ");

  // Parsed with the result schema (the model output's, plus the quote fields): a rules bug fails loudly instead of
  // shipping bad data.
  return ExtractionResult.parse({
    provider: "rules",
    scamType,
    tactic: TACTIC[scamType],
    timeline,
    payments,
    ...(chatPayments > MAX_RULE_PAYMENTS ? { rulePaymentsOver: true as const } : {}),
    suspects: rankSuspects(
      [...suspects.values()].map((s) => (review.has(s.token) || unsureAcc.has(s.token) ? { ...s, needsReview: true as const } : s)),
      { payTo: payments.map((p) => p.toToken) },
    ).slice(0, MAX_SUSPECTS),
    narrative: narrative.slice(0, 3000),
  });
}
