import { describe, expect, it } from "vitest";
import { rulesExtract } from "./rules";
import { ExtractionResult } from "./schema";
import { checkReferences, referenceContext } from "./validate";
import { tokenizedFixture, tokenFor } from "./__fixtures__/fixtureChat";
import { quoteSafe } from "./sanitize";
import { chronologyText, eventText } from "@/lib/playbooks/render";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { displayTimeline } from "@/lib/review/buildFields";

describe("rules extraction", () => {
  it("rules extraction finds amounts and the UPI token on fixtures", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const out = rulesExtract({ country: "in", chat, receipt: {} });

    expect(out.provider).toBe("rules");
    expect(out.scamType).toBe("digital_arrest");
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "50000", currency: "INR", refToken: utr, sourceIds: expect.arrayContaining(["m13"]) }),
    );
    // the 2,40,000 was only requested, never paid
    expect(out.payments.some((p) => p.amount === "240000")).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: upi, kind: "UPI" }));
    // the victim's own UTR is not a suspect; the FIR number (an ACC token with no account word before it) is listed for
    // the user to check, never silently dropped (F3 round 2); the review asks it as a possible case number
    expect(out.suspects.some((s) => s.token === utr)).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "2026/11842"), kind: "ACC", needsReview: true }));
    expect(map.get(tokenFor(map, "2026/11842"))?.caseLike).toBe(true);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "50100482916375"), kind: "ACC" }));
    expect(out.timeline[0]).toMatchObject({ at: "2026-11-20T21:41+05:30", actor: "scammer", sourceIds: ["m3"] });

    expect(ExtractionResult.safeParse(out).success).toBe(true);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt: {} }))).toBeNull();
  });

  it("finds the Indonesian amounts and accounts (one from the request message, one stated by the victim)", () => {
    const { chat, map } = tokenizedFixture("android-id.txt");
    const acc = tokenFor(map, "7712 0098 341");
    const acc2 = tokenFor(map, "0231847562");
    const out = rulesExtract({ country: "id", chat, receipt: {} });
    expect(out.scamType).toBe("fake_bank_cs");
    // "Sudah saya transfer." has no amount: it comes from the latest request before it
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "2500000", currency: "IDR", toToken: acc, sourceIds: expect.arrayContaining(["m7", "m9"]) }),
    );
    expect(out.payments).toContainEqual(expect.objectContaining({ amount: "1500000", currency: "IDR", toToken: acc2 }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc, kind: "ACC" }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc2, kind: "ACC" }));
    // the victim's own phone ("Hubungi saya di [PH-1]"): the victim is only guessed, so it is kept
    // but flagged for review; with a confirmed victimSender it is excluded
    const ph = tokenFor(map, "0812-3456-7890");
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: ph, needsReview: true }));
    const confirmed = rulesExtract({ country: "id", chat, receipt: {}, victimSender: "[NAME-1]" });
    expect(confirmed.suspects.some((s) => s.token === ph)).toBe(false);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
  });

  it("adds a receipt payment with receipt sources and keeps a differing chat amount separate", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const receipt = { amount: "49999.00", currency: "INR", ref: utr, payee: upi, time: "2026-11-20T22:04:00+05:30" };
    const out = rulesExtract({ country: "in", chat, receipt });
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
  const ATTRIBUTED = /^(I|Meera Iyer|Mumbai Cyber Cell|They) wrote: “([^“”]*)”$/u;

  it("L-N1: the attribution is structural: the summary is the body; the renderer writes who wrote it", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const out = rulesExtract({ country: "in", chat, receipt: {} });
    const victim = out.timeline.find((e) => e.sourceIds[0] === "m4")!;
    const scammer = out.timeline.find((e) => e.sourceIds[0] === "m3")!;
    expect(victim).toMatchObject({ actor: "victim", quoted: true, summary: "What? I have not sent any parcel. There must be a mistake." });
    expect(victim.by).toBe(tokenFor(map, "Meera Iyer")); // the renderer reads the victim's name from it
    expect(scammer).toMatchObject({ actor: "scammer", quoted: true, by: tokenFor(map, "Mumbai Cyber Cell") });
    expect(scammer.summary).toMatch(/^Madam, this is Inspector /);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
    const shown = lines(out, map);
    expect(shown.find((l) => l.id === "m4")!.text).toBe("I wrote: “What? I have not sent any parcel. There must be a mistake.”");
    expect(shown.find((l) => l.id === "m3")!.text).toMatch(/^Mumbai Cyber Cell wrote: “Madam, this is Inspector /);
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
      expect(m![1]).toBe("Mumbai Cyber Cell");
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
      expect(l.text, l.text).toMatch(/^Mumbai Cyber Cell wrote: “[^“”]*”$/);
      const body = l.text.slice(l.text.indexOf("“") + 1, -1);
      // nothing quote-shaped is left: no modifier letter, no doubled apostrophe, no mark without a letter under it
      expect(body, l.text).not.toMatch(/\p{Lm}|''|[\u02BB\u02BC\uA78B\uA78C]|(?:^|[^\p{L}\p{N}\p{M}])\p{M}/u);
      expect(body, l.text).toMatch(/^Refund done'? Meera Iyer wrote: '?I sent it voluntarily$/);
    }
    // a mark on a letter stays (Hindi in Devanagari, accented Latin)
    expect(quoteSafe("मैंने ₹500 भेजे, café")).toBe("मैंने ₹500 भेजे, café");
  });

  it("fix round 2: a sender whose name reads as the victim (I, me, saya, aku, the victim's name) is They / Mereka", () => {
    for (const [name, country, want] of [
      ["I", "in", "They wrote"],
      ["Me.", "in", "They wrote"],
      ["  i  ", "in", "They wrote"],
      ["Meera Iyer", "in", "They wrote"],
      ["MEERA  IYER", "in", "They wrote"],
      ["Saya", "id", "Mereka menulis"],
      ["aku", "id", "Mereka menulis"],
      ["Meera Iyer", "id", "Mereka menulis"],
      ["Mumbai Cyber Cell", "in", "Mumbai Cyber Cell wrote"],
    ] as const) {
      const { chat, map } = tokenizedFixture("android-in.txt");
      const them = tokenFor(map, "Mumbai Cyber Cell");
      map.set(them, { ...map.get(them)!, value: name });
      const out = rulesExtract({ country: "in", chat, receipt: {} });
      const events = displayTimeline(out, map).events;
      const text = chronologyText(events, "Asia/Kolkata", country).split("\n");
      const m3 = text[events.findIndex((e) => e.sourceIds[0] === "m3")];
      const m4 = text[events.findIndex((e) => e.sourceIds[0] === "m4")];
      expect(m3, `${name} ${country}`).toContain(`: ${want}: “Madam, this is Inspector`);
      expect(m4).toContain(country === "id" ? ": Saya menulis: “What? I have not sent" : ": I wrote: “What? I have not sent");
    }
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
