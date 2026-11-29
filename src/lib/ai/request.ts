// Builds the /api/extract request on the device: the chat is formatted for the AI, then tokenized with
// the case's one TokenMap (extended in place), and windowed to MAX_CHAT_CHARS; every receipt field is
// guarded, and each identifier field is sent as ONE token of its kind. Pure (no I/O), so what the
// "What the AI sees" panel shows is exactly what is sent.
import type { ChatMessage } from "@/lib/chat/parse";
import { parseAmounts, type ReceiptFields } from "@/lib/ocr/receipt";
import { assertNoRawIdentifiers, tokenize, type Kind, type TokenMap } from "@/lib/privacy/tokenize";
import { formatChatForAi } from "./prompt";
import { MAX_CHAT_CHARS, RECEIPT_KEYS, type ExtractionRequest, type ReceiptKey } from "./schema";

const PAY_WORDS = /\b(?:paid|pay|payment|transfer(?:red)?|sent|send|deposit(?:ed)?|bayar|dibayar|kirim|setor|tf)\b/i;
const REF_WORDS = /\b(?:UTR|RRN)\b/i;
const WINDOW_BEFORE_MS = 30 * 60_000;

/** A message that asks for or reports a payment: an amount with a payment word, or a UTR. */
export function isPaymentLike(m: ChatMessage): boolean {
  if (m.system) return false;
  return REF_WORDS.test(m.text) || (PAY_WORDS.test(m.text) && parseAmounts(m.text).length > 0);
}

export type PreparedChat = { text: string; kept: number; total: number; windowed: boolean };

/**
 * The chat as the AI receives it. When the whole chat is longer than `max` characters (after
 * tokenizing), keeps the messages from 30 minutes before the first payment-like message to the end,
 * then drops whole messages from the start until it fits; a single message that is still too long is
 * cut. Deterministic. Only the final text's tokens are added to `map`.
 */
export function prepareChat(
  messages: ChatMessage[],
  opts: { names: string[]; map: TokenMap; max?: number },
): PreparedChat {
  const max = opts.max ?? MAX_CHAT_CHARS;
  const total = messages.length;
  const tok = (ms: ChatMessage[], map: TokenMap) => tokenize(formatChatForAi(ms), { names: opts.names, existing: map }).text;
  const commit = (ms: ChatMessage[], windowed: boolean): PreparedChat => ({
    text: tok(ms, opts.map),
    kept: ms.length,
    total,
    windowed,
  });

  if (tok(messages, new Map(opts.map)).length <= max) return commit(messages, false);

  // 30 minutes before the first payment-like message, to the end
  let kept = messages;
  const first = messages.findIndex(isPaymentLike);
  if (first >= 0) {
    const from = Date.parse(messages[first].at) - WINDOW_BEFORE_MS;
    let start = messages.findIndex((m) => Date.parse(m.at) >= from);
    if (start < 0 || start > first) start = first;
    kept = messages.slice(start);
  }

  // drop whole messages from the start: estimate with per-message lengths, then confirm on the real text
  const scratch = new Map(opts.map);
  const lens = kept.map((m) => tok([m], scratch).length + 1);
  let sum = lens.reduce((a, b) => a + b, 0) - 1;
  let cut = 0;
  while (sum > max && cut < kept.length - 1) sum -= lens[cut++];
  kept = kept.slice(cut);
  while (kept.length > 1 && tok(kept, new Map(opts.map)).length > max) kept = kept.slice(1);

  // one message left and still too long: keep the start of its text
  if (tok(kept, new Map(opts.map)).length > max) {
    const m = kept[0];
    let lo = 0;
    let hi = m.text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const t = tok([{ ...m, text: (m.text.slice(0, mid) + "…").toWellFormed() }], new Map(opts.map));
      if (t.length <= max) lo = mid;
      else hi = mid - 1;
    }
    kept = [{ ...m, text: (m.text.slice(0, lo) + "…").toWellFormed() }];
  }
  return commit(kept, true);
}

const IDENTIFIER_FIELDS = new Set<ReceiptKey>(["payee", "payer", "account", "ref", "payeeName", "payerName", "payerAccount"]);
// a masked account ("XXXX4821") identifies nothing and has no token: it stays on the device
const MASKED = /^[xX*•]{2,}\d{3,4}$/;
const PREFER: Record<string, Kind[]> = {
  payee: ["UPI", "ACC", "PH", "NAME"],
  account: ["ACC", "UPI", "PH"],
  ref: ["UTR", "ACC"],
  payer: ["ACC", "UPI", "PH", "NAME"],
  payeeName: ["NAME"],
  payerName: ["NAME"],
  payerAccount: ["ACC", "UPI", "PH"],
};
const MAX_RECEIPT_CHARS = 200;

function pick(spans: Array<{ kind: Kind; token: string }>, key: ReceiptKey): string {
  for (const k of PREFER[key] ?? []) {
    const s = spans.find((x) => x.kind === k);
    if (s) return s.token;
  }
  return spans[0].token;
}

/** One identifier value as one token; a name the detector misses becomes a NAME token. */
function fieldToken(value: string, key: ReceiptKey, map: TokenMap, names: string[]): string {
  const r = tokenize(value, { names, existing: map });
  if (r.spans.length) return pick(r.spans, key);
  // only a name-like value in a field that holds a name (never a reference or an account)
  if (PREFER[key].includes("NAME") && !/\d/.test(value)) {
    const asName = tokenize(value, { names: [...names, value], existing: map });
    if (asName.spans.length) return pick(asName.spans, key);
  }
  // nothing to hide (e.g. a short alphanumeric ref): the route drops it before the AI and lists it in droppedFields
  return r.text;
}

/** The receipt as sent: {} without one; identifier fields as one token each; every value guarded. */
export function tokenizeReceipt(
  fields: ReceiptFields | null,
  map: TokenMap,
  names: string[],
): Partial<Record<ReceiptKey, string>> {
  const out: Partial<Record<ReceiptKey, string>> = {};
  if (!fields) return out;
  for (const k of RECEIPT_KEYS) {
    const v = fields[k]?.value?.trim();
    if (!v || (k === "payerAccount" && MASKED.test(v))) continue;
    let sent: string;
    if (IDENTIFIER_FIELDS.has(k)) sent = fieldToken(v, k, map, names);
    else {
      try {
        assertNoRawIdentifiers(v);
        sent = v;
      } catch {
        sent = tokenize(v, { names, existing: map }).text;
      }
    }
    out[k] = sent.slice(0, MAX_RECEIPT_CHARS);
  }
  return out;
}

/** The NAME (or other) token of one chat sender, when it tokenizes to exactly one token. */
export function senderToken(name: string, names: string[], map: TokenMap): string | undefined {
  const r = tokenize(name, { names, existing: map });
  return r.spans.length === 1 && r.text.trim() === r.spans[0].token ? r.spans[0].token : undefined;
}

/** Names hidden everywhere: the chat's senders plus the names printed on the receipts. */
export function hiddenNames(senders: string[], receipts: Array<ReceiptFields | null>): string[] {
  const names = [...senders];
  for (const r of receipts) {
    for (const k of ["payeeName", "payer", "payerName"] as const) {
      const v = r?.[k]?.value?.trim();
      // only name-like values: an account or UPI is tokenized by its own kind
      if (v && /\p{L}{2,}/u.test(v) && !/\d|@/.test(v) && !names.includes(v)) names.push(v);
    }
  }
  return names;
}

export type AiRequestInput = {
  caseId: string;
  country: "in" | "id";
  messages: ChatMessage[];
  senders: string[];
  /** OCR'd receipts; the first is sent with the request (the others are cross-checked on the device). */
  receipts: Array<ReceiptFields | null>;
  /** The real name of the sender the user marked as "This is me" (or the person they help). */
  victim?: string;
  /** The case's one TokenMap: extended in place. */
  map: TokenMap;
};

export type AiRequest = { body: ExtractionRequest; chat: PreparedChat; names: string[] };

export function buildAiRequest(input: AiRequestInput): AiRequest {
  const names = hiddenNames(input.senders, input.receipts);
  const chat = input.messages.length
    ? prepareChat(input.messages, { names, map: input.map })
    : { text: "", kept: 0, total: 0, windowed: false };
  const receipt = tokenizeReceipt(input.receipts[0] ?? null, input.map, names);
  const victimSender = input.victim && input.senders.includes(input.victim) ? senderToken(input.victim, names, input.map) : undefined;
  return {
    body: {
      caseId: input.caseId,
      country: input.country,
      chat: chat.text,
      receipt,
      ...(victimSender ? { victimSender } : {}),
    },
    chat,
    names,
  };
}
