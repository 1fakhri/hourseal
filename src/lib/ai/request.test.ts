import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseWhatsAppExport, type ChatMessage } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult, type ReceiptFields } from "@/lib/ocr/receipt";
import { assertNoRawIdentifiers, type TokenMap } from "@/lib/privacy/tokenize";
import { ExtractionRequest, MAX_CHAT_CHARS, TOKEN_SRC } from "./schema";
import { parseChatLines } from "./prompt";
import { buildAiRequest, isPaymentLike, prepareChat, tokenizeReceipt } from "./request";

const fx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const TOKEN = new RegExp(`^${TOKEN_SRC}$`);

function msg(i: number, at: string, sender: string, text: string): ChatMessage {
  return { id: `m${i}`, line: i, at, sender, text, attachments: [], system: false };
}
const minute = (n: number) => new Date(Date.UTC(2026, 10, 20, 10, 0) + n * 60_000).toISOString().replace(".000Z", "+00:00");

describe("isPaymentLike", () => {
  it("needs an amount with a payment word, or a UTR", () => {
    expect(isPaymentLike(msg(1, minute(0), "A", "I have transferred ₹50,000 just now"))).toBe(true);
    expect(isPaymentLike(msg(1, minute(0), "A", "mohon transfer biaya verifikasi Rp 2.500.000"))).toBe(true);
    expect(isPaymentLike(msg(1, minute(0), "A", "UTR [UTR-1]"))).toBe(true);
    expect(isPaymentLike(msg(1, minute(0), "A", "Terdeteksi transaksi sebesar Rp 12.500.000"))).toBe(false);
    expect(isPaymentLike(msg(1, minute(0), "A", "please send it"))).toBe(false);
    expect(isPaymentLike({ ...msg(1, minute(0), "", "paid ₹5,000"), system: true })).toBe(false);
  });
});

describe("prepareChat", () => {
  it("sends the whole chat when it fits, tokenized, with every sender a token", () => {
    const parsed = parseWhatsAppExport(fx("android-in.txt"), { tz: "Asia/Kolkata" });
    const map: TokenMap = new Map();
    const r = prepareChat(parsed.messages, { names: parsed.senders, map });
    expect(r.windowed).toBe(false);
    expect(r.kept).toBe(parsed.messages.length);
    expect(r.text.length).toBeLessThanOrEqual(MAX_CHAT_CHARS);
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    expect(r.text).not.toContain("418297365012");
    expect(r.text).not.toContain("rbi.safecustody@oksbi");
    expect(parseChatLines(r.text).every((l) => l.system || TOKEN.test(l.sender))).toBe(true);
    // the shared map now holds the chat's tokens
    expect([...map.values()].some((v) => v.value === "418297365012")).toBe(true);
  });

  it("windows a long chat: from 30 minutes before the first payment-like message to the end", () => {
    const filler = "Hello, how are you doing today? I hope everything is fine with the family. ".repeat(2);
    const messages: ChatMessage[] = [];
    for (let i = 0; i < 120; i++) messages.push(msg(i + 1, minute(i), i % 2 ? "Asha Rao" : "Vikram Das", filler));
    // the first payment-like message at minute 100: messages from minute 70 on are kept
    messages[100] = msg(101, minute(100), "Vikram Das", "Pay ₹20,000 to 9876543210@ybl now");
    messages[105] = msg(106, minute(105), "Asha Rao", "I paid ₹20,000, UTR 418297365012");
    const map: TokenMap = new Map();
    const r = prepareChat(messages, { names: ["Asha Rao", "Vikram Das"], map });
    expect(r.windowed).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(MAX_CHAT_CHARS);
    const ids = parseChatLines(r.text).map((l) => l.id);
    expect(ids[0]).toBe("m71");
    expect(ids.at(-1)).toBe("m120");
    expect(r.kept).toBe(50);
    expect(r.total).toBe(120);
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
  });

  it("trims from the start when the window is still too long, and is deterministic", () => {
    const long = "x".repeat(400) + " ";
    const messages: ChatMessage[] = [];
    for (let i = 0; i < 80; i++) messages.push(msg(i + 1, minute(i), "Asha Rao", long));
    messages[2] = msg(3, minute(2), "Asha Rao", "I paid ₹1,000 just now");
    const a = prepareChat(messages, { names: ["Asha Rao"], map: new Map() });
    const b = prepareChat(messages, { names: ["Asha Rao"], map: new Map() });
    expect(a.text).toBe(b.text);
    expect(a.text.length).toBeLessThanOrEqual(MAX_CHAT_CHARS);
    const ids = parseChatLines(a.text).map((l) => l.id);
    expect(ids.at(-1)).toBe("m80"); // the end is always kept
    expect(ids[0]).not.toBe("m1"); // trimmed from the start
    // every kept message is whole and consecutive
    const n = ids.map((x) => Number(x.slice(1)));
    expect(n.every((x, i) => i === 0 || x === n[i - 1] + 1)).toBe(true);
    // as many messages as fit: one more would not
    expect(a.text.length + long.length + 40).toBeGreaterThan(MAX_CHAT_CHARS);
  });

  it("cuts a single oversized message to fit", () => {
    const r = prepareChat([msg(1, minute(0), "Asha Rao", "word ".repeat(5000))], { names: ["Asha Rao"], map: new Map() });
    expect(r.text.length).toBeLessThanOrEqual(MAX_CHAT_CHARS);
    expect(r.text.startsWith("m1 | ")).toBe(true);
    expect(r.windowed).toBe(true);
  });
});

describe("L3: an oversized message is tokenized first, then cut between tokens", () => {
  const TOKEN_G = new RegExp(TOKEN_SRC, "g");
  it.each(Array.from({ length: 40 }, (_, i) => i))("no digit of a split identifier reaches the AI (offset %i)", (k) => {
    // a 14-digit account straddles the cut for some offsets; before the fix the first 1-8 digits went raw
    const text = "x ".repeat(60 + k) + "50100482916375 and OTP 482915 then Inspector Rathore " + "y ".repeat(400);
    const map: TokenMap = new Map();
    const r = prepareChat([msg(1, minute(0), "Asha Rao", text)], { names: ["Asha Rao"], map, max: 200 + k });
    expect(r.text.length).toBeLessThanOrEqual(200 + k);
    expect(r.text.startsWith("m1 | ")).toBe(true);
    const body = r.text.slice(r.text.indexOf("]: ") + 3);
    expect(body.replace(TOKEN_G, ""), body).not.toMatch(/\d/);
    expect(body).not.toContain("Rathore");
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    // never inside a token: every "[" opens a whole token
    expect(body.replace(TOKEN_G, "")).not.toContain("[");
    // only tokens that were sent are in the case map
    for (const t of map.keys()) expect(r.text).toContain(t);
  });
});

describe("tokenizeReceipt", () => {
  it("sends each identifier field as one token of its kind, sharing the chat's tokens", () => {
    const parsed = parseWhatsAppExport(fx("android-in.txt"), { tz: "Asia/Kolkata" });
    const map: TokenMap = new Map();
    prepareChat(parsed.messages, { names: parsed.senders, map });
    const fields = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
    const r = tokenizeReceipt(fields, map, parsed.senders);
    expect(r.amount).toBe("49999.00");
    expect(r.currency).toBe("INR");
    for (const k of ["payee", "ref", "payer"] as const) expect(r[k]).toMatch(TOKEN);
    expect(r.payee).toMatch(/^\[UPI-\d+\]$/);
    expect(r.ref).toMatch(/^\[REF-\d+\]$/);
    // the receipt's UTR is the chat's UTR: the same token
    expect(map.get(r.ref!)?.value).toBe("418297365012");
    expect(parseChatLines(prepareChat(parsed.messages, { names: parsed.senders, map }).text).some((l) => l.text.includes(r.ref!))).toBe(true);
    // the payer is a name ("Meera Iyer"): one NAME token
    expect(r.payer).toMatch(/^\[NAME-\d+\]$/);
    for (const v of Object.values(r)) expect(() => assertNoRawIdentifiers(v!)).not.toThrow();
  });

  it("makes a name a NAME token when the detector has no token for it", () => {
    const map: TokenMap = new Map();
    const r = tokenizeReceipt(parseReceipt(ocr("bca-receipt.ocr.json"), "ID"), map, []);
    expect(r.payeeName).toMatch(/^\[NAME-\d+\]$/);
    expect(map.get(r.payeeName!)?.value).toBe("PT Layanan Nasabah");
    expect(r.account).toMatch(/^\[ACC-\d+\]$/);
    expect(r.bank).toBe("BRI");
    expect(r.amount).toBe("2500000");
  });

  it("refuses a value over 200 characters instead of cutting it", () => {
    const fields = { bank: { value: "Bank ".repeat(60) }, amount: { value: "49999.00" } } as unknown as ReceiptFields;
    const r = tokenizeReceipt(fields, new Map(), []);
    expect(r.bank).toBeUndefined();
    expect(r.amount).toBe("49999.00");
  });

  it("returns {} without a receipt and leaves a non-identifier short ref for the server to drop", () => {
    expect(tokenizeReceipt(null, new Map(), [])).toEqual({});
    const fields = { ref: { value: "TXN8F3K2" } } as unknown as ReceiptFields;
    const r = tokenizeReceipt(fields, new Map(), []);
    expect(r.ref).toBe("TXN8F3K2");
  });
});

describe("buildAiRequest", () => {
  it("builds a request the route schema accepts, with the victim as a sender token", () => {
    const parsed = parseWhatsAppExport(fx("android-id.txt"), { tz: "Asia/Jakarta" });
    const map: TokenMap = new Map();
    const receipts = [parseReceipt(ocr("bca-receipt.ocr.json"), "ID"), parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID")];
    const req = buildAiRequest({
      caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10",
      country: "id",
      messages: parsed.messages,
      senders: parsed.senders,
      receipts,
      victim: "Dewi Lestari",
      map,
    });
    expect(ExtractionRequest.safeParse(req.body).success).toBe(true);
    // the victim's anchor: the picked sender string, exactly (fix round 3)
    expect(req.body.victimSender).toBe([...map].find(([, v]) => v.value === "Dewi Lestari")?.[0]);
    expect(map.get(req.body.victimSender!)?.value).toBe("Dewi Lestari");
    // both payee names are hidden in the chat as well
    expect(req.body.chat).not.toContain("PT Layanan Nasabah");
    expect(req.body.chat).not.toContain("PT Verifikasi Aman");
    expect(JSON.stringify(req.body)).not.toMatch(/0231847562|7712 0100 9834 105|0812-3456-7890/);
    expect(() => assertNoRawIdentifiers(JSON.stringify(req.body))).not.toThrow();
  });

  it("leaves victimSender out when nobody is chosen", () => {
    const parsed = parseWhatsAppExport(fx("android-in.txt"), { tz: "Asia/Kolkata" });
    const req = buildAiRequest({
      caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10",
      country: "in",
      messages: parsed.messages,
      senders: parsed.senders,
      receipts: [],
      map: new Map(),
    });
    expect(req.body.victimSender).toBeUndefined();
    expect(req.body.receipt).toEqual({});
  });
});
