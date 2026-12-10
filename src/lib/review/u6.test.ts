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

// ---- item 8 ----
import { mergeRuleSuspects } from "@/lib/ai/extract";
import { numberGroups } from "./beats";
import { AI_UNSURE_REASON } from "./buildFields";
import type { ReviewInputs } from "./model";

/** The Indonesia demo as Gemini answered it on production: the model also listed the name the chat gives for the second
 *  account ("a.n. PT Verifikasi Aman", m11), a name the rules don't find (the request carries the first receipt only). */
function indonesiaGemini(extra: { token: string; sourceIds: string[] }[] = []): ReviewInputs {
  const i = indonesia("gemini");
  const tok = [...i.map].find(([, v]) => v.value === "PT Verifikasi Aman")![0];
  const model = { ...i.x, suspects: [...i.x.suspects.map((s) => ({ token: s.token, kind: s.kind, sourceIds: s.sourceIds })), { token: tok, kind: "NAME" as const, sourceIds: ["m11"] }, ...extra.map((e) => ({ ...e, kind: "NAME" as const }))] };
  const merged = mergeRuleSuspects(model, rulesExtract(i.input!));
  return { ...i, x: { ...i.x, suspects: merged.suspects } };
}

describe("U6 item 8: a name printed on a receipt is the receipt's, in its transfer", () => {
  it("PT Verifikasi Aman (receipt 2) is Transfer 2's 'Name the scammer used', sourced to receipt 2, never 'the AI was not sure'", () => {
    const b = buildBeats(indonesiaGemini(), emptyReviewState());
    const name = b.numbers.find((r) => r.field.value === "PT Verifikasi Aman");
    expect(name, "in the numbers").toBeDefined();
    expect(name!.field.source).toMatchObject({ kind: "receipt", fileId: "r2" });
    expect(name!.field.status).toBe("ok");
    expect(name!.field.reason).toBeUndefined();
    expect(b.suspects.map((r) => r.field.value)).not.toContain("PT Verifikasi Aman");
    expect(b.view.fields.filter((f) => f.reason === AI_UNSURE_REASON)).toEqual([]);
    // both transfers have their name row, as the rules path does
    const g = numberGroups(b.numbers);
    expect(g.transfers.map((t) => t.rows.filter((r) => r.field.key === "suspect.name").map((r) => r.field.value))).toEqual([["PT Layanan Nasabah"], ["PT Verifikasi Aman"]]);
  });

  it("control: a name only the AI found, on no receipt, is still asked with the AI's doubt", () => {
    const j = indonesiaGemini([{ token: "[NAME-9]", sourceIds: ["m7"] }]);
    const b = buildBeats({ ...j, map: new Map([...j.map, ["[NAME-9]", { kind: "NAME", value: "Budi Santoso" } as never]]) }, emptyReviewState());
    const budi = b.suspects.find((r) => r.field.value === "Budi Santoso");
    expect(budi).toBeDefined();
    expect(budi!.check).toBe(true);
    expect(budi!.question).toBe(AI_UNSURE_REASON);
  });
});
