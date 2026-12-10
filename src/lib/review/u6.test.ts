// U6: defects from the post-U5 production capture. The demo cases through the device pipeline (testkit), as U4/U5.
import { describe, expect, it } from "vitest";
import { rulesExtract } from "@/lib/ai/rules";
import { displayTimeline } from "./buildFields";
import { chronologyText, eventText } from "@/lib/playbooks/render";
import { india } from "./testkit";

describe("U6 item 6: a shortened chronology quote", () => {
  it("the India demo's 9:44 PM message is cut at a word and ends with … inside the quote", () => {
    const i = india();
    const ev = displayTimeline(i.x, i.map).events.find((e) => e.summary.includes("digital arrest"))!;
    const line = eventText(ev);
    expect(line).toMatch(/^Mumbai Cyber Cell \(other person\) wrote: “Your Aadhaar .* including family\. Any…”$/);
    expect(line).not.toContain("violatio”");
    // the report's chronology carries it the same way
    expect(chronologyText([ev], "Asia/Kolkata")).toContain("including family. Any…”");
  });

  it("a long message is never cut inside a word or a token, and the cut is marked with …", () => {
    const words = Array.from({ length: 60 }, (_, k) => `word${k}`).join(" ");
    const chat = [
      "m1 | 2026-11-20 21:00 +05:30 | [NAME-2]: pay [UPI-1] now",
      `m2 | 2026-11-20 21:01 +05:30 | [NAME-2]: ${words} [UPI-1] ${words}`,
    ].join("\n");
    const x = rulesExtract({ country: "in", chat, receipt: {}, victimSender: "[NAME-1]" });
    const s = x.timeline.find((e) => e.sourceIds[0] === "m2")!.summary;
    expect(s.length).toBeLessThanOrEqual(200);
    expect(s).toMatch(/ (word\d+|\[UPI-1\])…$/);
    const ev = { at: "2026-11-20T21:01+05:30", summary: s, quoted: true as const, actor: "scammer" };
    expect(eventText(ev)).toMatch(/…”$/);
  });

  it("a message that fits is quoted whole, with no …", () => {
    const i = india();
    const ev = displayTimeline(i.x, i.map).events.find((e) => e.summary.startsWith("What? I have not sent"))!;
    expect(eventText(ev)).toBe("I wrote: “What? I have not sent any parcel. There must be a mistake.”");
  });
});

// ---- item 7 ----
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { buildAiRequest } from "@/lib/ai/request";
import { parseReceipt } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { buildBeats } from "./beats";
import { emptyReviewState } from "./model";
import { chatFx, indonesia, ocr } from "./testkit";

/** The Indonesia demo chat, edited, through the rules as the device sends it (both receipts). */
function idRules(edit: (chat: string) => string) {
  const parsed = parseWhatsAppExport(edit(chatFx("android-id.txt")), { tz: "Asia/Jakarta" });
  const map: TokenMap = new Map();
  const req = buildAiRequest({
    caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10",
    country: "id",
    messages: parsed.messages,
    senders: parsed.senders,
    receipts: [parseReceipt(ocr("bca-receipt.ocr.json"), "ID"), parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID")],
    victim: "Dewi Lestari",
    map,
  });
  return rulesExtract(req.body);
}

describe("U6 item 7: an amount the chat gives as something else is never offered as what you sent", () => {
  it("the Indonesia demo: the fake 'suspicious transaction' Rp 12.500.000 is not a choice, under either provider", () => {
    for (const p of ["rules", "gemini"] as const) {
      const inputs = indonesia(p);
      const asks = buildBeats(inputs, emptyReviewState()).numbers.filter((r) => r.ask);
      expect(asks, p).toHaveLength(1);
      expect(asks[0].ask!.choices, p).toEqual(["2500000"]);
    }
    const borrowed = idRules((c) => c).payments.find((x) => x.amountBorrowed)!;
    expect(borrowed.amountChoices).toEqual(["2500000"]);
  });

  it("control: a scammer message that asks for money since the last payment is still offered (X2), largest first", () => {
    const more = idRules((c) =>
      c.replace(
        "20/11/2026 21.34 - CS Bank Nusantara: <Media tidak disertakan>",
        "20/11/2026 21.34 - CS Bank Nusantara: Kalau gagal, mohon transfer Rp 3.000.000 ke rekening yang sama.",
      ),
    );
    expect(more.payments.find((x) => x.amountBorrowed)!.amountChoices).toEqual(["3000000", "2500000"]);
    // a fee named without a verb is a request too ("The penalty is …", X2)
    const fee = idRules((c) =>
      c.replace("20/11/2026 21.34 - CS Bank Nusantara: <Media tidak disertakan>", "20/11/2026 21.34 - CS Bank Nusantara: Denda keterlambatan Rp 750.000."),
    );
    expect(fee.payments.find((x) => x.amountBorrowed)!.amountChoices).toEqual(["2500000", "750000"]);
  });
});
