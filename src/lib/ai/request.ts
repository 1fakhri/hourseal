// Builds the /api/extract request on the device: the chat is formatted for the AI, then tokenized with
// the case's one TokenMap (extended in place), and windowed to MAX_CHAT_CHARS; every receipt field is
// guarded, and each identifier field is sent as ONE token of its kind. Pure (no I/O), so what the
// "What the AI sees" panel shows is exactly what is sent.
import type { ChatMessage } from "@/lib/chat/parse";
import { parseAmounts, type ReceiptFields } from "@/lib/ocr/receipt";
import { assertNoRawIdentifiers, tokenize, victimAnchor, type Kind, type NameLinks, type TokenMap } from "@/lib/privacy/tokenize";
import { normalizeForMatch, OTP_KEYWORD_RE } from "@/lib/privacy/detect";
import { TOKEN_SRC } from "@/lib/privacy/tokens";
import { formatBody, formatChatForAi } from "./prompt";
import { MAX_CHAT_CHARS, RECEIPT_KEYS, type ExtractionRequest, type ReceiptKey } from "./schema";

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
const ELLIPSIS = "…";

const PAY_WORDS = /\b(?:paid|pay|payment|transfer(?:red)?|sent|send|deposit(?:ed)?|bayar|dibayar|kirim|setor|tf)\b/i;
const REF_WORDS = /\b(?:UTR|RRN)\b/i;
const WINDOW_BEFORE_MS = 30 * 60_000;

/** A message that asks for or reports a payment: an amount with a payment word, or a UTR. */
export function isPaymentLike(m: ChatMessage): boolean {
  if (m.system) return false;
  return REF_WORDS.test(m.text) || (PAY_WORDS.test(m.text) && parseAmounts(m.text).length > 0);
}

/**
 * `raws`: each token occurrence's own text on the phone, in reading order (the "What the AI sees" phone pane shows
 * "Ibu Dewi" where the AI gets the label it shares with "Dewi Lestari"). Device only, never sent.
 */
export type PreparedChat = { text: string; kept: number; total: number; windowed: boolean; raws?: string[] };

// A code: 4-8 digits with up to two spaces, dots, commas or hyphens between any two ("482915", "731 554",
// "482-915", "4829  15"). Run on normalizeForMatch output, where a Unicode digit is an ASCII digit and a digit that
// needs two UTF-16 units (mathematical bold "𝟒") is followed by the \x01 filler.
const CODE_SRC = String.raw`\d\x01*(?:[ .,\-]{0,2}\d\x01*){3,7}`;
// A message that is only a code, perhaps quoted or bracketed, perhaps with a closing "." or "!": '"482915"', "482915.".
const BARE_CODE = new RegExp(String.raw`^\s*["'“”‘’(\[]*${CODE_SRC}["'“”‘’)\].!]*\s*$`);
const CODE_CONTEXT = 3;

/**
 * Ids of messages that are only a code and follow, within the last CODE_CONTEXT messages, one that mentions an OTP /
 * code / kode / PIN / verification (from either side: "Tell me the OTP" … "482915"). The header between the two
 * puts the reply out of the detector's keyword window, so the chat pass marks it.
 */
export function bareCodeReplies(messages: ChatMessage[]): Set<string> {
  const out = new Set<string>();
  messages.forEach((m, i) => {
    if (m.system || !BARE_CODE.test(normalizeForMatch(m.text))) return;
    if (messages.slice(Math.max(0, i - CODE_CONTEXT), i).some((p) => !p.system && OTP_KEYWORD_RE.test(p.text))) out.add(m.id);
  });
  return out;
}

// the code itself inside a bare-code body (only white space, quotes, brackets or a closing mark around it)
const CODE_IN_BODY = new RegExp(CODE_SRC);

/**
 * formatChatForAi, plus the span of each bare code. Located in the body exactly as formatted (continuation lines
 * indented), which ends the line: offsets taken on the raw text would miss the digits of a multi-line message.
 */
function formatWithCodes(
  ms: ChatMessage[],
  codes: Set<string>,
): { text: string; extra: Array<{ start: number; end: number; kind: "OTP" }>; senders: Array<{ start: number; end: number }> } {
  const extra: Array<{ start: number; end: number; kind: "OTP" }> = [];
  // each line's sender field, so what is detected there is matched as a sender: by its raw string exactly (U2 fix rounds 2-4)
  const senders: Array<{ start: number; end: number }> = [];
  let off = 0;
  const lines = ms.map((m) => {
    const line = formatChatForAi([m]);
    if (!m.system && m.sender) {
      const sender = m.sender.replace(/[\r\n]+/g, " ");
      const end = line.length - formatBody(m.text).length - 2;
      if (end >= sender.length && line.slice(end - sender.length, end) === sender) senders.push({ start: off + end - sender.length, end: off + end });
    }
    if (codes.has(m.id)) {
      const body = formatBody(m.text);
      // position-preserving, so Unicode digits are found at the same offsets
      const hit = CODE_IN_BODY.exec(normalizeForMatch(body));
      if (hit && line.endsWith(body)) {
        const start = off + line.length - body.length + hit.index;
        extra.push({ start, end: start + hit[0].length, kind: "OTP" });
      }
    }
    off += line.length + 1;
    return line;
  });
  return { text: lines.join("\n"), extra, senders };
}

/**
 * The chat as the AI receives it. When the whole chat is longer than `max` characters (after
 * tokenizing), keeps the messages from 30 minutes before the first payment-like message to the end,
 * then drops whole messages from the start until it fits; a single message that is still too long is
 * tokenized whole and then cut at white space between tokens (never inside a token, never before
 * tokenizing: a cut identifier could otherwise slip under the detector's rules). Deterministic. Only the
 * final text's tokens are added to `map`.
 */
export function prepareChat(
  messages: ChatMessage[],
  opts: { names: string[]; map: TokenMap; max?: number; links?: NameLinks },
): PreparedChat {
  const max = opts.max ?? MAX_CHAT_CHARS;
  const total = messages.length;
  const codes = bareCodeReplies(messages);
  const run = (ms: ChatMessage[], map: TokenMap) => {
    const f = formatWithCodes(ms, codes);
    return tokenize(f.text, { names: opts.names, existing: map, extra: f.extra, links: opts.links, senders: f.senders });
  };
  const tok = (ms: ChatMessage[], map: TokenMap) => run(ms, map).text;
  const commit = (ms: ChatMessage[], windowed: boolean): PreparedChat => {
    const r = run(ms, opts.map);
    return { text: r.text, kept: ms.length, total, windowed, raws: r.spans.map((s) => s.raw) };
  };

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

  // one message left and still too long: tokenize it whole, then keep the start of the tokenized text
  if (tok(kept, new Map(opts.map)).length > max) {
    const scratch = new Map(opts.map);
    const f = formatWithCodes(kept, codes);
    const whole = tokenize(f.text, { names: opts.names, existing: scratch, extra: f.extra, links: opts.links, senders: f.senders });
    const text = cutTokenized(whole.text, max);
    const inText = [...text.matchAll(TOKEN_G)];
    for (const t of inText) if (!opts.map.has(t[0]) && scratch.has(t[0])) opts.map.set(t[0], scratch.get(t[0])!);
    return { text, kept: 1, total, windowed: true, raws: whole.spans.slice(0, inText.length).map((s) => s.raw) };
  }
  return commit(kept, true);
}

/**
 * The start of an already tokenized one-message chat, at most `max` characters with the "…" mark: cut at white
 * space, never inside a token or the message header, and only where the result still passes the guard (cutting
 * can only remove text, but a shape check that looks at what follows is re-checked anyway).
 */
function cutTokenized(full: string, max: number): string {
  const headerEnd = full.indexOf(": ") + 2;
  const tokens = [...full.matchAll(TOKEN_G)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const insideToken = (i: number) => tokens.some((t) => i > t.start && i < t.end);
  let end = Math.min(full.length, max - ELLIPSIS.length);
  for (;;) {
    while (end > headerEnd && (insideToken(end) || !/\s/.test(full[end] ?? " "))) end--;
    // drop trailing white space before the mark
    let e = end;
    while (e > headerEnd && /\s/.test(full[e - 1])) e--;
    const text = (full.slice(0, Math.max(e, headerEnd)) + ELLIPSIS).toWellFormed();
    if (e <= headerEnd) return text;
    try {
      assertNoRawIdentifiers(text);
      return text;
    } catch {
      end = e - 1;
    }
  }
}

const IDENTIFIER_FIELDS = new Set<ReceiptKey>(["payee", "payer", "account", "ref", "payeeName", "payerName", "payerAccount"]);
// a masked account ("XXXX4821") identifies nothing and has no token: it stays on the device
const MASKED = /^[xX*•]{2,}\d{3,4}$/;
const PREFER: Record<string, Kind[]> = {
  payee: ["UPI", "ACC", "PH", "NAME"],
  account: ["ACC", "UPI", "PH"],
  ref: ["REF", "UTR", "ACC"],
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

// the payer side of the receipt is the victim's own upload: its names are the victim's anchor (U2 fix round 3)
const PAYER_SIDE = new Set<ReceiptKey>(["payer", "payerName"]);

/** One identifier value as one token; a name the detector misses becomes a NAME token. */
function fieldToken(value: string, key: ReceiptKey, map: TokenMap, names: string[], links?: NameLinks): string {
  const victim = PAYER_SIDE.has(key) && links?.anchor ? { asVictim: true as const } : {};
  // the receipt's reference row is a reference in both countries ([REF-n]), whatever its length (UI gate 2, M1)
  const r = tokenize(value, { names, existing: map, links, ...victim, ...(key === "ref" ? { as: "REF" as const } : {}) });
  if (r.spans.length) return pick(r.spans, key);
  // only a name-like value in a field that holds a name (never a reference or an account)
  if (PREFER[key].includes("NAME") && !/\d/.test(value)) {
    const asName = tokenize(value, { names: [...names, value], existing: map, links, ...victim });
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
  links?: NameLinks,
): Partial<Record<ReceiptKey, string>> {
  const out: Partial<Record<ReceiptKey, string>> = {};
  if (!fields) return out;
  for (const k of RECEIPT_KEYS) {
    const v = fields[k]?.value?.trim();
    if (!v || (k === "payerAccount" && MASKED.test(v))) continue;
    let sent: string;
    if (IDENTIFIER_FIELDS.has(k)) sent = fieldToken(v, k, map, names, links);
    else {
      try {
        assertNoRawIdentifiers(v);
        sent = v;
      } catch {
        sent = tokenize(v, { names, existing: map, links }).text;
      }
    }
    // too long to be one receipt value: not sent (cutting could split an identifier), never cut
    if (sent.length > MAX_RECEIPT_CHARS) continue;
    out[k] = sent;
  }
  return out;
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
  // the victim's one anchor token, before anything is tokenized: the picked sender string, exactly (U2 fix round 3).
  // Only that exact sender string is the victim; the receipt's payer side always is.
  const anchor = input.victim ? victimAnchor(input.map, input.victim) : undefined;
  // first names link to their one full name in this input, never onto the victim (the picked sender, the receipt's
  // payer name) or another sender (UI gate 2, M1). Linking only: it never decides who the victim is.
  const victims = [input.victim, input.receipts[0]?.payerName?.value].filter((v): v is string => !!v?.trim());
  const links: NameLinks = { names, senders: input.senders, victims, ...(anchor ? { anchor } : {}) };
  const chat = input.messages.length
    ? prepareChat(input.messages, { names, map: input.map, links })
    : { text: "", kept: 0, total: 0, windowed: false };
  const receipt = tokenizeReceipt(input.receipts[0] ?? null, input.map, names, links);
  const victimSender = anchor && input.senders.includes(input.victim!) ? anchor : undefined;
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
