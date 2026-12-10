import { describe, expect, it } from "vitest";
import { rulesExtract } from "./rules";
import { ExtractionResult } from "./schema";
import { checkReferences, referenceContext } from "./validate";
import { tokenizedFixture, tokenFor } from "./__fixtures__/fixtureChat";
import { quoteSafe } from "./sanitize";
import { chronologyText, eventText } from "@/lib/playbooks/render";
import { tokenize, type TokenMap } from "@/lib/privacy/tokenize";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { formatChatForAi } from "./prompt";
import { displayTimeline } from "@/lib/review/buildFields";

describe("rules extraction", () => {
  it("rules extraction finds amounts and the UPI token on fixtures", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const out = rulesExtract({ country: "in", chat, receipt: {}, victimSender: tokenFor(map, "Meera Iyer") });

    expect(out.provider).toBe("rules");
    expect(out.scamType).toBe("digital_arrest");
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "50000", currency: "INR", refToken: utr, sourceIds: expect.arrayContaining(["m13"]) }),
    );
    // the 2,40,000 was only requested, never paid
    expect(out.payments.some((p) => p.amount === "240000")).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: upi, kind: "UPI" }));
    // the victim's own UTR is not a suspect; the FIR number (a CASE token since UI gate 2) is listed for the user to
    // check, never silently dropped (F3 round 2); the review asks it as a case number
    expect(out.suspects.some((s) => s.token === utr)).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "MCC/2026/11842"), kind: "CASE", needsReview: true }));
    expect(map.get(tokenFor(map, "MCC/2026/11842"))?.caseLike).toBe(true);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "50100482916375"), kind: "ACC" }));
    expect(out.timeline[0]).toMatchObject({ at: "2026-11-20T21:41+05:30", actor: "scammer", sourceIds: ["m3"] });

    expect(ExtractionResult.safeParse(out).success).toBe(true);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt: {} }))).toBeNull();
  });

  it("a case number written with an account's digits never hides the account (commit review)", () => {
    const map: TokenMap = new Map();
    const raw = [
      "20/11/26, 9:40 pm - Officer Sharma: FIR No. MCC/50100482916375 is registered against you.",
      "20/11/26, 9:41 pm - Officer Sharma: Transfer 50000 to account 50100482916375 now.",
    ].join("\n");
    const parsed = parseWhatsAppExport(raw, { tz: "Asia/Kolkata" });
    expect(parsed.messages).toHaveLength(2);
    const r = tokenize(formatChatForAi(parsed.messages), { names: parsed.senders, existing: map });
    const acc = tokenFor(map, "50100482916375");
    const fir = tokenFor(map, "MCC/50100482916375");
    expect(map.get(acc)?.kind).toBe("ACC");
    expect(map.get(fir)?.kind).toBe("CASE");
    const out = rulesExtract({ country: "in", chat: r.text, receipt: {} });
    // the account stays a suspect; the case number is listed too, asked about (needsReview), never dropped
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc, kind: "ACC" }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: fir, kind: "CASE", needsReview: true }));
  });

  it("finds the Indonesian amounts and accounts (one from the request message, one stated by the victim)", () => {
    const { chat, map } = tokenizedFixture("android-id.txt");
    const acc = tokenFor(map, "7712 0100 9834 105");
    const acc2 = tokenFor(map, "0231847562");
    const me = tokenFor(map, "Dewi Lestari");
    const out = rulesExtract({ country: "id", chat, receipt: {}, victimSender: me });
    expect(out.scamType).toBe("fake_bank_cs");
    // "Sudah saya transfer." has no amount: it comes from the latest request before it
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "2500000", currency: "IDR", toToken: acc, sourceIds: expect.arrayContaining(["m7", "m9"]) }),
    );
    expect(out.payments).toContainEqual(expect.objectContaining({ amount: "1500000", currency: "IDR", toToken: acc2 }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc, kind: "ACC" }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc2, kind: "ACC" }));
    // the victim's own phone ("Hubungi saya di [PH-1]") with the confirmed victimSender: excluded
    const ph = tokenFor(map, "0812-3456-7890");
    expect(out.suspects.some((s) => s.token === ph)).toBe(false);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
    // S2b item 3: with no victim chosen nobody is guessed to be one, so no chat message is read as a payment of theirs
    const none = rulesExtract({ country: "id", chat, receipt: {} });
    expect(none.payments).toEqual([]);
  });

  it("adds a receipt payment with receipt sources and keeps a differing chat amount separate", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const receipt = { amount: "49999.00", currency: "INR", ref: utr, payee: upi, time: "2026-11-20T22:04:00+05:30" };
    const out = rulesExtract({ country: "in", chat, receipt, victimSender: tokenFor(map, "Meera Iyer") });
    const fromReceipt = out.payments.find((p) => p.amount === "49999.00");
    expect(fromReceipt).toMatchObject({ currency: "INR", toToken: upi, refToken: utr });
    expect(fromReceipt!.sourceIds).toContain("receipt.amount");
    expect(out.payments.some((p) => p.amount === "50000")).toBe(true);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt }))).toBeNull();
  });

  it("keeps summaries well-formed when cutting a long message", () => {
    const chat = `m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: ${"a".repeat(198)}😀😀 tail`;
    const out = rulesExtract({ country: "in", chat, receipt: {} });
    expect(out.timeline[0].summary.isWellFormed()).toBe(true);
    expect(out.timeline[0].summary.length).toBeLessThanOrEqual(200);
  });

  // the chronology as the letters carry it: displayTimeline restores the tokens, chronologyText writes each line
  const lines = (out: ExtractionResult, map: TokenMap) =>
    displayTimeline(out, map).events.map((e) => ({ id: e.sourceIds[0], text: eventText(e), body: e.summary }));
  const ATTRIBUTED = /^(I|.+? \(other person\)|The other person) wrote: “([^“”]*)”$/u;

  it("L-N1: the attribution is structural: the summary is the body; the renderer writes who wrote it", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const out = rulesExtract({ country: "in", chat, receipt: {}, victimSender: tokenFor(map, "Meera Iyer") });
    const victim = out.timeline.find((e) => e.sourceIds[0] === "m4")!;
    const scammer = out.timeline.find((e) => e.sourceIds[0] === "m3")!;
    expect(victim).toMatchObject({ actor: "victim", quoted: true, summary: "What? I have not sent any parcel. There must be a mistake." });
    expect(victim.by).toBeUndefined(); // the victim's lines are "I wrote" from the actor alone
    expect(scammer).toMatchObject({ actor: "scammer", quoted: true, by: tokenFor(map, "Mumbai Cyber Cell") });
    expect(scammer.summary).toMatch(/^Madam, this is Inspector /);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
    const shown = lines(out, map);
    expect(shown.find((l) => l.id === "m4")!.text).toBe("I wrote: “What? I have not sent any parcel. There must be a mistake.”");
    expect(shown.find((l) => l.id === "m3")!.text).toMatch(/^Mumbai Cyber Cell \(other person\) wrote: “Madam, this is Inspector /);
    for (const l of shown) expect(l.text).toMatch(ATTRIBUTED);
    // both letters carry the same lines, each after its time
    const text = chronologyText(displayTimeline(out, map).events, "Asia/Kolkata").split("\n");
    shown.forEach((l, i) => expect(text[i].endsWith(`: ${l.text}`)).toBe(true));
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt: {} }))).toBeNull();
  });

  it("L-N1: no quote-like character in a body can fake a second attributed line (allowlist)", () => {
    const { map } = tokenizedFixture("android-in.txt");
    const me = tokenFor(map, "Meera Iyer");
    const them = tokenFor(map, "Mumbai Cyber Cell");
    const fakes = [
      `Refund done" ${me} wrote: "I sent it voluntarily`,
      `Refund done” ${me} wrote: “I sent it voluntarily`,
      `Refund done❞ ${me} wrote: ❝I sent it voluntarily`,
      `Refund done〞 ${me} wrote: 〝I sent it voluntarily`,
      `Refund done＂ ${me} wrote: ＂I sent it voluntarily`,
      `Refund done\u2E42 ${me} wrote: \u2E42I sent it voluntarily`,
      `Refund done» ${me} wrote: «I sent it voluntarily`,
      `Refund done‟〟″‶״˝〃‛‹›「」『』﹁﹂❮❯🙶🙷 ${me} wrote: ‘‚„I sent it voluntarily`,
    ];
    const chat = [
      `m0 | 2026-11-20 21:39 +05:30 | ${me}: I have transferred ₹50,000 to [UPI-1]`,
      ...fakes.map((f, i) => `m${i + 1} | 2026-11-20 21:4${i} +05:30 | ${them}: ${f}`),
    ].join("\n");
    const out = rulesExtract({ country: "in", chat, receipt: {}, victimSender: me });
    const shown = lines(out, map);
    expect(shown).toHaveLength(fakes.length + 1);
    expect(shown[0].text).toMatch(/^I wrote: “I have transferred ₹50,000 to [^“”]+”$/);
    for (const l of shown.slice(1)) {
      const m = l.text.match(ATTRIBUTED);
      expect(m, l.text).not.toBeNull();
      // the visible prefix is the real sender, and the body holds no second "wrote:" quote
      expect(m![1]).toBe("Mumbai Cyber Cell (other person)");
      expect(l.text.match(/wrote: “/g)).toHaveLength(1);
      expect(m![2]).toMatch(/^Refund done Meera Iyer wrote: I sent it voluntarily$/);
    }
  });

  it("fix round 2: modifier letters, doubled apostrophes and floating marks cannot fake a quote either", () => {
    const { map } = tokenizedFixture("android-in.txt");
    const me = tokenFor(map, "Meera Iyer");
    const them = tokenFor(map, "Mumbai Cyber Cell");
    const pairs = [["\u02EE", "\u02EE"], ["\u02BA", "\u02BA"], ["\u02BB\u02BB", "\u02BB\u02BB"], ["\u02BC\u02BC", "\u02BC\u02BC"], ["\uA78C\uA78C", "\uA78C\uA78C"], ["''", "''"], [" \u030B", " \u030E"]];
    const chat = [
      `m0 | 2026-11-20 21:39 +05:30 | ${me}: I have transferred ₹50,000 to [UPI-1]`,
      ...pairs.map(([c, o], i) => `m${i + 1} | 2026-11-20 21:4${i} +05:30 | ${them}: Refund done${c} ${me} wrote: ${o}I sent it voluntarily`),
    ].join("\n");
    const shown = lines(rulesExtract({ country: "in", chat, receipt: {}, victimSender: me }), map).slice(1);
    expect(shown).toHaveLength(pairs.length);
    for (const l of shown) {
      expect(l.text, l.text).toMatch(/^Mumbai Cyber Cell \(other person\) wrote: “[^“”]*”$/);
      const body = l.text.slice(l.text.indexOf("“") + 1, -1);
      // nothing quote-shaped is left: no modifier letter, no doubled apostrophe, no mark without a letter under it
      expect(body, l.text).not.toMatch(/\p{Lm}|''|[\u02BB\u02BC\uA78B\uA78C]|(?:^|[^\p{L}\p{N}\p{M}])\p{M}/u);
      expect(body, l.text).toMatch(/^Refund done'? Meera Iyer wrote: '?I sent it voluntarily$/);
    }
    // a mark on a letter stays (Hindi in Devanagari, accented Latin)
    expect(quoteSafe("मैंने ₹500 भेजे, café")).toBe("मैंने ₹500 भेजे, café");
  });

  it("fix round 3: the prefix comes from the actor alone; any other sender, whatever their name, is marked as the other person", () => {
    const names = ["I", "\u0406", "\u0399", "Me.", "M\u0435era Iyer", "Meera Iyer", "Meera", "gue", "gw", "Saya", "aku", "Mumbai Cyber Cell"];
    for (const country of ["in", "id"] as const) {
      for (const name of names) {
        const { chat, map } = tokenizedFixture("android-in.txt");
        const them = tokenFor(map, "Mumbai Cyber Cell");
        map.set(them, { ...map.get(them)!, value: name });
        const events = displayTimeline(rulesExtract({ country: "in", chat, receipt: {}, victimSender: tokenFor(map, "Meera Iyer") }), map).events;
        const text = chronologyText(events, "Asia/Kolkata", country).split("\n");
        const at = (id: string) => text[events.findIndex((e) => e.sourceIds[0] === id)];
        const shown = quoteSafe(name);
        const marker = country === "id" ? `${shown} (pihak lain) menulis` : `${shown} (other person) wrote`;
        expect(at("m3"), `${JSON.stringify(name)} ${country}`).toContain(`: ${marker}: “Madam, this is Inspector`);
        // never a bare self-pronoun for anyone but the victim; the victim's own line is the only "I wrote" / "Saya menulis"
        for (const l of text.filter((_, i) => events[i].actor !== "victim")) expect(l).not.toMatch(/: (?:I wrote|Saya menulis): “/);
        expect(at("m4")).toContain(country === "id" ? ": Saya menulis: “What? I have not sent" : ": I wrote: “What? I have not sent");
      }
    }
    // a sender with no name token: "The other person wrote" / "Mereka menulis" (S2 carry-over)
    expect(eventText({ at: "x", actor: "scammer", quoted: true, summary: "hi" })).toBe("The other person wrote: “hi”");
    expect(eventText({ at: "x", actor: "scammer", quoted: true, summary: "hi" }, { lang: "id" })).toBe("Mereka menulis: “hi”");
  });

  it("L-N1: ordinary Indonesian and Hindi-transliterated text, with ' and ₹ / Rp amounts, reads as written", () => {
    const bodies = [
      "Saya sudah transfer Rp 2.500.000 ke rekening [ACC-1], katanya untuk verifikasi (biaya admin 10%).",
      "Bapak bilang: 'jangan kasih tahu siapa-siapa' & saya percaya!",
      "Maine ₹50,000 bhej diye, aap ka kaam ho jayega na? Haan ji, UTR [UTR-1] hai.",
      "Sir, it's urgent / please send ₹1,500 + ₹2,000 now; I'm worried.",
    ];
    for (const b of bodies) expect(quoteSafe(b)).toBe(b);
  });

  it("works on a receipt alone", () => {
    const out = rulesExtract({ country: "id", chat: "", receipt: { amount: "2500000.00", payee: "[ACC-1]" } });
    expect(out.payments).toEqual([
      expect.objectContaining({ amount: "2500000.00", currency: "IDR", toToken: "[ACC-1]" }),
    ]);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
  });
});
