import { describe, expect, it } from "vitest";
import type { ChatSlot } from "@/lib/case/data";
import type { ChatMessage } from "@/lib/chat/parse";
import { isIdentifier } from "./FormSteps";
import { railChatLine, tsaShort } from "./EvidenceRail";

const msg = (id: string, sender: string, at: string, text: string): ChatMessage => ({ id, line: 1, at, sender, text, attachments: [], system: false });
const chat = (messages: ChatMessage[], victim?: string): ChatSlot => ({
  fileId: "f",
  messages,
  senders: [...new Set(messages.map((m) => m.sender))],
  dateOrder: "dmy",
  ambiguous: false,
  orderChosen: true,
  victim,
  mediaCount: 0,
});

describe("railChatLine (the rail's chat line, taste-7 ruling 1)", () => {
  const ms = [
    msg("m1", "Scammer", "2026-12-12T18:00:00+05:30", "Pay Rs. 50,000 now to verify your account."),
    msg("m2", "Meera", "2026-12-12T18:15:00+05:30", "I have transferred ₹50,000 just now."),
  ];

  it("never reads the chat before the victim is chosen (H-1)", () => {
    expect(railChatLine(chat(ms), "2026-12-12T18:14:00+05:30", "50,000.00")).toBeNull();
  });

  it("the victim's own line naming the receipt's amount, and the amount to ring", () => {
    // the India demo: the receipt's ₹49,999.00 against the chat's ₹50,000 (the case's own one-rupee mismatch, within 1 %)
    expect(railChatLine(chat(ms, "Meera"), "2026-12-12T18:14:00+05:30", "49,999.00")!.msg.id).toBe("m2");
    // an amount no line names, or comes near: no line, never a line naming another amount
    expect(railChatLine(chat(ms, "Meera"), "2026-12-12T18:14:00+05:30", "40,000.00")).toBeNull();
    const same = railChatLine(chat(ms, "Meera"), "2026-12-12T18:14:00+05:30", "50,000.00")!;
    expect(same.msg.id).toBe("m2");
    expect(same.amount).toBe("₹50,000");
    expect(same.mine).toBe(true);
    expect(same.other).toBe("Scammer");
  });

  it("no receipt amount: no line", () => {
    expect(railChatLine(chat(ms, "Meera"), "2026-12-12T18:14:00+05:30")).toBeNull();
  });

  it("two transfers (the Indonesian demo chat): the scammer's request naming the receipt's amount, never the other transfer", () => {
    // the lines of public/demo/id-chat.zip around the two transfers; the victim's first "Sudah saya transfer." names no amount
    const id = [
      msg("m1", "CS Bank Nusantara", "2026-11-20T21:16:00+07:00", "Selamat malam Ibu Dewi, kami dari Customer Service Bank Nusantara. Terdeteksi transaksi mencurigakan di kartu Ibu sebesar Rp 12.500.000."),
      msg("m2", "CS Bank Nusantara", "2026-11-20T21:33:00+07:00", "Baik Bu, mohon transfer biaya verifikasi Rp 2.500.000 ke rekening BRI 7712 0100 9834 105 a.n. PT Layanan Nasabah."),
      msg("m3", "Dewi Lestari", "2026-11-20T21:42:00+07:00", "Sudah saya transfer. Hubungi saya di 0812-3456-7890."),
      msg("m4", "CS Bank Nusantara", "2026-11-20T21:48:00+07:00", "Verifikasi belum selesai Bu. Mohon transfer biaya aktivasi Rp 1.500.000 ke rekening BCA 0231847562 a.n. PT Verifikasi Aman."),
      msg("m5", "Dewi Lestari", "2026-11-20T21:56:00+07:00", "Sudah saya transfer lagi Rp 1.500.000 ke BCA 0231847562."),
      msg("m6", "Dewi Lestari", "2026-11-21T08:10:00+07:00", "Saldo saya berkurang Rp 4.000.000. Saya baru sadar ini penipuan."),
    ];
    const first = railChatLine(chat(id, "Dewi Lestari"), "2026-11-20T21:42:00+07:00", "Rp 2.500.000")!;
    expect(first.msg.id).toBe("m2");
    expect(first.amount).toBe("Rp 2.500.000");
    expect(first.mine).toBe(false);
    // the second transfer's receipt: the victim's own line naming it
    expect(railChatLine(chat(id, "Dewi Lestari"), "2026-11-20T21:56:00+07:00", "Rp 1.500.000")!.msg.id).toBe("m5");
    // an amount no line names: no line
    expect(railChatLine(chat(id, "Dewi Lestari"), "2026-11-20T21:42:00+07:00", "Rp 999.000")).toBeNull();
  });
});

describe("tsaShort", () => {
  it("names the authority in one word", () => {
    expect(tsaShort("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1")).toBe("DigiCert");
    expect(tsaShort("FreeTSA.org TSA")).toBe("FreeTSA");
  });
});

describe("isIdentifier (one mono rule, taste-7 ruling 3)", () => {
  it("sets numbers grouped by spaces in mono, never a sentence or an amount", () => {
    expect(isIdentifier("+91 54019 27386")).toBe(true);
    expect(isIdentifier("7712 0100 9834 105")).toBe(true);
    expect(isIdentifier("418297365012")).toBe(true);
    expect(isIdentifier("secure.helpdesk.mh@okaxis")).toBe(true);
    expect(isIdentifier("12 Des 2026, 19.53 WIB")).toBe(false);
    expect(isIdentifier("I paid 50000 to them on the call")).toBe(false);
    expect(isIdentifier("12-12-2026")).toBe(false);
  });
});
