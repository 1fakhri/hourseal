// Task U4: what the final production capture found. The report must not contradict the receipt (items 1-4), and the
// demo data must not trip its own checks (items 5-6). Each case runs the device pipeline end to end, with the rules
// output standing in for a model where it says so.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import type { ExtractionResult } from "@/lib/ai/schema";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { digitsOf } from "@/lib/privacy/detect";
import { demoReceipts } from "@/lib/demo/timeline";
import { englishSentences } from "@/lib/ai/language";
import { buildPrompt } from "@/lib/ai/prompt";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { applyReview, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";
import { amountSource, buildBeats, chooseAmount, chooseMismatch, chooseSuspect, confirmNumbers, confirmSuggested, payeeQuestion, readStory } from "./beats";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const meta = (country: "in" | "id", tz: string) => ({ country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" });

/** A rules output standing in for a model's result, as runExtraction returns one (rulePayments always set). */
const asModel = (r: ExtractionResult, provider: "rules" | "gemini"): ExtractionResult =>
  provider === "rules" ? r : { ...r, provider, rulePayments: r.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i))) };

export function india(provider: "rules" | "gemini" = "rules"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  return { x: asModel(rulesExtract(req.body), provider), input: req.body, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}

export function indonesia(provider: "rules" | "gemini" = "rules"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-id.txt"), { tz: "Asia/Jakarta" });
  const r1 = parseReceipt(ocr("bca-receipt.ocr.json"), "ID");
  const r2 = parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [r1, r2], victim: "Dewi Lestari", map });
  return {
    x: asModel(rulesExtract(req.body), provider),
    input: req.body,
    receipts: [
      { fileId: "r1", fields: r1 },
      { fileId: "r2", fields: r2 },
    ],
    map,
    opts: { tz: "Asia/Jakarta", country: "id", messages: parsed.messages },
  };
}

/** Every beat answered the way the demo is walked: the receipt's amount first, the numbers confirmed, every flagged
 *  suspect the scammer's except a case number, and the story and chronology read. */
export function finish(inputs: ReviewInputs, s: ReviewState = emptyReviewState()): ReviewState {
  for (const r of buildBeats(inputs, s).numbers.filter((x) => x.ask && x.ask.chosen === null && !x.ask.removed)) s = chooseAmount(s, r, r.ask!.choices[0]);
  let b = buildBeats(inputs, s);
  for (const m of b.mismatches.filter((x) => !x.chosen)) s = chooseMismatch(s, m, "receipt");
  b = buildBeats(inputs, s);
  s = confirmNumbers(s, b);
  b = buildBeats(inputs, s);
  for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, r.caseLike ? "not" : "scammer");
  s = confirmSuggested(s, buildBeats(inputs, s));
  return readStory(s, applyReview(inputs, s), { rules: inputs.x.provider === "rules" });
}

export function report(inputs: ReviewInputs): RenderedPlaybook {
  const view = applyReview(inputs, finish(inputs));
  const country = inputs.opts.country;
  return renderPlaybook(country === "in" ? indiaPlaybook : indonesiaPlaybook, view.fields, meta(country, inputs.opts.tz));
}

describe("U4 item 1: India's 'paid to' is the payee the receipt shows", () => {
  for (const provider of ["rules", "gemini"] as const) {
    it(`${provider}: the 1930 script, the portal and the bank letter name the receipt's payee, never the chat's other UPI ID`, () => {
      const inputs = india(provider);
      const payee = inputs.receipts[0].fields.payee!.value;
      expect(payee).toBe("secure.helpdesk.mh@okaxis");
      const r = report(inputs);
      const call = r.callCard!.lines.map((l) => l.text).find((l) => l.startsWith("I paid to"));
      expect(call).toBe(`I paid to UPI ID ${payee}.`);
      const fields = r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields));
      const paidTo = fields.filter((f) => f.label.startsWith("Paid to"));
      expect(paidTo.length).toBeGreaterThan(0);
      for (const f of paidTo) expect(f.value).toBe(payee);
      const letter = r.letters.find((l) => l.id === "bank-letter")!.text;
      const lines = letter.split("\n").filter((l) => /paid to/i.test(l));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) {
        expect(l).toContain(`paid to UPI ID ${payee}`);
        expect(l).not.toContain("rbi.safecustody@oksbi");
      }
      // the chat's UPI ID, marked the scammer's, stays in its own suspect field
      const upis = fields.filter((f) => f.label.startsWith("Suspect UPI ID")).map((f) => f.value);
      expect(upis).toContain("rbi.safecustody@oksbi");
      expect(upis).toContain(payee);
    });
  }

  it("the chat's suggested UPI ID is still asked about against the receipt on Who did you pay?", () => {
    const inputs = india("rules");
    const b = buildBeats(inputs, emptyReviewState());
    const row = b.suspects.find((r) => r.field.value === "rbi.safecustody@oksbi")!;
    expect(row.check).toBe(true);
    expect(row.question).toBe(payeeQuestion("secure.helpdesk.mh@okaxis"));
    // the receipt's payee is a number read from the receipt (beat 2), not a question
    expect(b.numbers.some((r) => r.field.value === "secure.helpdesk.mh@okaxis")).toBe(true);
  });
});

describe("U4 item 2: an account holder's name is only ever a name shown as that account's holder", () => {
  for (const provider of ["rules", "gemini"] as const) {
    it(`${provider}: the police letter and the IASC forms never list the chat's display name as a holder`, () => {
      const inputs = indonesia(provider);
      const r = report(inputs);
      const letter = r.letters.find((l) => l.id === "kronologi")!.text;
      const holders = letter.split("\n").find((l) => l.startsWith("Nama pemilik rekening tujuan"))!;
      expect(holders).toBe("Nama pemilik rekening tujuan: PT Layanan Nasabah, PT Verifikasi Aman");
      expect(letter).not.toMatch(/atas nama CS Bank Nusantara/);
      const names = r.forms.map((f) => f.steps.flatMap((s) => s.fields).find((x) => x.label.startsWith("Nama Pemilik Rekening"))!.value);
      expect(names).toEqual(["PT Layanan Nasabah", "PT Verifikasi Aman"]);
    });
  }

  it("one account, no receipt payee name: the holder is left for the user, never the sender's display name", () => {
    const inputs = indonesia("rules");
    // the receipts show no payee name (a real case may lack it)
    const receipts = inputs.receipts.slice(0, 1).map((r) => ({ ...r, fields: { ...r.fields, payeeName: null, payee: null } }));
    const r = report({ ...inputs, receipts });
    const letter = r.letters.find((l) => l.id === "kronologi")!.text;
    expect(letter).not.toContain("Nama pemilik rekening tujuan: CS Bank Nusantara");
    for (const f of r.forms) {
      const name = f.steps.flatMap((s) => s.fields).find((x) => x.label.startsWith("Nama Pemilik Rekening"))!;
      expect(name.value).not.toBe("CS Bank Nusantara");
    }
  });
});

describe("U4 items 3 and 5: the Indonesia sample data is complete and passes its own checks", () => {
  it("item 5: the sample BRI account has 15 digits everywhere, so Check never warns about its length", () => {
    const inputs = indonesia("rules");
    const r1 = inputs.receipts[0].fields;
    expect(r1.bank?.value).toBe("BRI");
    expect(digitsOf(r1.account!.value)).toHaveLength(15);
    // the chat names the same account, digit for digit
    expect(digitsOf(chatFx("android-id.txt"))).toContain(digitsOf(r1.account!.value));
    const bri = demoReceipts("id", "2026-12-10T15:00:00.000Z")[0].rows.find(([k]) => k === "No. rekening")![1];
    expect(digitsOf(bri)).toBe(digitsOf(r1.account!.value));
    const view = applyReview(inputs, emptyReviewState());
    const accounts = view.fields.filter((f) => f.key === "suspect.account");
    expect(accounts.length).toBe(2);
    for (const f of accounts) expect([f.reason ?? "", ...(f.notes ?? [])].join(" ")).not.toMatch(/usually have/);
  });

  it("item 3: the sample receipts show the payer's bank and (masked) account, so IASC Data Korban is filled", () => {
    for (const rec of indonesia("rules").receipts) {
      expect(rec.fields.payerBank?.value).toBe("BCA");
      expect(rec.fields.payerAccount?.value).toMatch(/^X{4,}\d{4}$/);
    }
    for (const row of demoReceipts("id", "2026-12-10T15:00:00.000Z")) {
      expect(row.rows).toContainEqual(["Dari", "Dewi Lestari"]);
      expect(row.rows.find(([k]) => k === "Bank")?.[1]).toMatch(/^BCA rek\. X{4,}\d{4}$/);
    }
    const r = report(indonesia("rules"));
    for (const f of r.forms) {
      const korban = f.steps.find((s) => s.title.startsWith("Step 2"))!.fields;
      expect(korban.find((x) => x.label.startsWith("Nama Bank"))).toMatchObject({ value: "BCA", missing: false });
      const acc = korban.find((x) => x.label.startsWith("Nomor Rekening"))!;
      expect(acc.missing).toBe(false);
      expect(acc.value).toMatch(/^X{4,}\d{4}$/);
    }
  });

  it("item 3 control: a real case whose receipts lack the payer's details still says it didn't find them", () => {
    const inputs = indonesia("rules");
    const receipts = inputs.receipts.map((r) => ({ ...r, fields: { ...r.fields, payer: null, payerName: null, payerBank: null, payerAccount: null } }));
    const r = report({ ...inputs, receipts });
    const korban = r.forms[0].steps.find((s) => s.title.startsWith("Step 2"))!.fields;
    expect(korban.find((x) => x.label.startsWith("Nama Bank"))).toMatchObject({ value: "", missing: true });
    expect(korban.find((x) => x.label.startsWith("Nomor Rekening"))).toMatchObject({ value: "", missing: true });
  });
});

describe("U4 item 5: the shipped Indonesian demo chat is the fixture", () => {
  it("public/demo/id-chat.zip holds exactly android-id.txt (line endings aside)", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(readFileSync(resolve(process.cwd(), "public/demo/id-chat.zip")));
    const names = Object.keys(zip.files);
    expect(names).toEqual(["Chat WhatsApp dengan CS Bank Nusantara.txt"]);
    const lf = (s: string) => s.replace(/\r\n/g, "\n");
    expect(lf(await zip.file(names[0])!.async("string"))).toBe(lf(chatFx("android-id.txt")));
  });
});

// the English story and chronology Gemini wrote for the production Indonesia demo (frames id-12c, id-13, id-15)
const EN_STORY =
  "I contacted customer support regarding my credit card and was addressed by CS Bank Nusantara claiming to be from Bank Nusantara. They claimed there was a suspicious transaction and asked for an OTP, which I provided. Then they instructed me to send Rp 2.500.000 to account {ACC} for verification. After transferring a total of Rp 4.000.000, I realized it was a scam.";
const EN_TIMELINE = [
  "The caller claiming to be from Bank Nusantara reported a suspicious transaction and demanded an OTP to cancel it.",
  "The caller instructed me to transfer Rp 2.500.000 as a verification fee to account {ACC}.",
  "I realized I had been scammed after losing Rp 4.000.000.",
];
const ID_STORY =
  "Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara. Mereka meminta kode OTP dan saya mengirimkannya. Kemudian saya mentransfer Rp 2.500.000 ke rekening {ACC} sebagai biaya verifikasi.";

/** The Indonesia demo as a model result whose free text is `story` and `timeline` (tokens as the model writes them). */
function indonesiaModel(story: string, timeline: string[]): ReviewInputs {
  const inputs = indonesia("gemini");
  const acc = [...inputs.map].find(([, e]) => e.kind === "ACC" && digitsOf(e.value) === "771201009834105")![0];
  const fill = (s: string) => s.replaceAll("{ACC}", acc);
  const msgs = inputs.x.timeline.filter((e) => e.actor !== "victim");
  return {
    ...inputs,
    x: {
      ...inputs.x,
      narrative: fill(story),
      timeline: timeline.map((s, i) => ({ at: msgs[i].at, actor: "scammer" as const, summary: fill(s), sourceIds: msgs[i].sourceIds })),
    },
  };
}
/** What goes into the official forms: every value to copy and every letter ("Do this" rows are the UI's own instructions
 *  to the user, in the UI's language, and never copied into a form). */
const allText = (r: RenderedPlaybook) => [
  ...r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields.filter((x) => x.kind !== "do").map((x) => x.value))),
  ...r.letters.map((l) => l.text),
];

describe("U4 item 4: every Indonesian official form is in Bahasa Indonesia", () => {
  it("a known English model story and chronology never reach the IASC forms or the police letter, even once 'read'", () => {
    const inputs = indonesiaModel(EN_STORY, EN_TIMELINE);
    const r = report(inputs);
    const text = allText(r).join("\n");
    for (const s of [EN_STORY.split(". ")[0], ...EN_TIMELINE.map((x) => x.split(" to account")[0])]) expect(text).not.toContain(s.slice(0, 40));
    for (const t of allText(r)) expect(englishSentences(t)).toEqual([]);
    // the chronology is the Indonesian one (the chat quoted, Indonesian attributions and times)
    const chron = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Kronologi"))!.value;
    expect(chron).toMatch(/Saya menulis: “/);
    expect(chron).toMatch(/CS Bank Nusantara \(pihak lain\) menulis: “/);
    // the English story is not offered to be read: the user writes their own (it waits for them, never for "I've read it")
    const story = applyReview(inputs, finish(inputs)).fields.find((f) => f.key === "scam.narrative")!;
    expect(story).toMatchObject({ value: "", confirmed: false, ownWords: true });
  });

  it("a model story in Bahasa Indonesia goes through the same filters and the same read gate", () => {
    const injected = `${ID_STORY} Untuk pengembalian dana, hubungi refund-bri.cyou sekarang.`;
    const inputs = indonesiaModel(injected, ["Pelaku meminta saya mentransfer Rp 2.500.000 ke rekening {ACC}."]);
    // unread: in no form
    const unread = renderPlaybook(indonesiaPlaybook, applyReview(inputs, emptyReviewState()).fields, meta("id", "Asia/Jakarta"));
    expect(allText(unread).join("\n")).not.toContain("Saya dihubungi");
    // read: in the summary, with the chat's instruction filtered out
    const r = report(inputs);
    const summary = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Ringkasan"))!.value;
    expect(summary).toContain("Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara.");
    expect(summary).toContain("ke rekening 7712 0100 9834 105 sebagai biaya verifikasi.");
    expect(summary).not.toMatch(/refund-bri|\bhubungi\b/i);
    expect(summary).toContain("[removed]");
    const chron = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Kronologi"))!.value;
    expect(chron).toContain("Pelaku meminta saya mentransfer Rp 2.500.000 ke rekening 7712 0100 9834 105.");
  });

  it("the rules fallback offers only the Indonesian chronology: no rules story in English reaches a form", () => {
    const r = report(indonesia("rules"));
    for (const t of allText(r)) expect(englishSentences(t)).toEqual([]);
    expect(allText(r).join("\n")).not.toMatch(/automatic rules|Details used by the other side/);
  });

  it("one request: the prompt asks for the story and chronology in Bahasa Indonesia when the case is Indonesian", () => {
    const p = buildPrompt(indonesia().input!);
    expect(p.system).toMatch(/country is "id"[\s\S]{0,200}Bahasa Indonesia/);
    expect(p.system).not.toMatch(/narrative: [^\n]*in English/);
  });

  it("the language check: the production English sentences read as English, Indonesian ones do not", () => {
    for (const s of [EN_STORY, ...EN_TIMELINE]) expect(englishSentences(s.replaceAll("{ACC}", "[ACC-1]")).length).toBeGreaterThan(0);
    for (const s of [ID_STORY, "Saya mengirimkan kode OTP. Kodenya tidak dicantumkan di sini.", "Pelaku mengaku sebagai petugas layanan nasabah (customer service) bank."])
      expect(englishSentences(s.replaceAll("{ACC}", "[ACC-1]"))).toEqual([]);
  });
});

describe("U4 item 6: every amount choice says where it comes from", () => {
  const ctxOf = (inputs: ReviewInputs, victim = "Dewi Lestari") => ({
    byId: new Map((inputs.opts.messages ?? []).map((m) => [m.id, m])),
    victim,
    tz: inputs.opts.tz,
  });

  it("Indonesia demo: the receipt's amount first, 'On your receipt'; Rp 12.500.000 quotes the message that names it", () => {
    const inputs = indonesia("rules");
    const row = buildBeats(inputs, emptyReviewState()).numbers.find((r) => r.ask)!;
    expect(row.ask!.choices).toEqual(["2500000", "12500000"]);
    const said = row.ask!.choices.map((v, i) => amountSource(row.ask!.from[i], v, ctxOf(inputs)));
    expect(said[0]).toBe("On your receipt");
    expect(said[1]).toBe("In CS Bank Nusantara's message, 9:16 PM: “…transaksi mencurigakan di kartu Ibu sebesar Rp 12.500.000”");
  });

  it("without a receipt, the borrowed amount quotes the request it came from; the quote follows the chronology's rules", () => {
    const inputs = indonesia("rules");
    const msgs = inputs.opts.messages!.map((m) =>
      m.text.includes("biaya verifikasi") ? { ...m, text: "Mohon transfer biaya verifikasi Rp 2.500.000 ke rekening BRI 7712 0100 9834 105, “segera” 🙏 hubungi 0812-9999-1234" } : m,
    );
    const noReceipt = { ...inputs, receipts: [], opts: { ...inputs.opts, messages: msgs } };
    const row = buildBeats(noReceipt, emptyReviewState()).numbers.find((r) => r.ask)!;
    const said = row.ask!.choices.map((v, i) => amountSource(row.ask!.from[i], v, { ...ctxOf(noReceipt) }));
    expect(said[0]).toBe("In CS Bank Nusantara's message, 9:16 PM: “…transaksi mencurigakan di kartu Ibu sebesar Rp 12.500.000”");
    expect(said[1]).toBe("In CS Bank Nusantara's message, 9:33 PM: “Mohon transfer biaya verifikasi Rp 2.500.000…”");
    // the user's own message reads "your message"; a model-only amount says so
    expect(amountSource({ kind: "chat", messageId: msgs.find((m) => m.sender === "Dewi Lestari")!.id }, "1", ctxOf(noReceipt))).toMatch(/^In your message, /);
    expect(amountSource({ kind: "ai" }, "1", ctxOf(noReceipt))).toBe("Only the AI read this amount");
  });

  it("a quoted sender or message can never fake a quote: allowlisted after it is read, links and numbers taken out", () => {
    const m = { id: "m99", line: 99, at: "2026-11-20T21:20:00+07:00", sender: "CS “Bank” 🏦", text: "Buka bit.ly/x atau 0812-9999-1234 lalu “bayar” Rp 9.000.000", attachments: [], system: false };
    const said = amountSource({ kind: "chat", messageId: "m99" }, "9000000", { byId: new Map([["m99", m]]), victim: "Dewi Lestari", tz: "Asia/Jakarta" });
    expect(said).toBe("In CS Bank's message, 9:20 PM: “Buka … atau … lalu bayar Rp 9.000.000”");
  });
});

describe("U4 (found on the Gemini frame): a one-time code is never written out in the story", () => {
  it("the model's [OTP-n] in the story is left out, as the chronology leaves it out (UI gate 2, B3)", () => {
    const inputs = indonesia("gemini");
    const otp = [...inputs.map].find(([, e]) => e.kind === "OTP")![0];
    const withOtp = indonesiaModel(`Pelaku meminta kode OTP ${otp} dan saya mengirimkannya. ${ID_STORY}`, ["Pelaku meminta saya mentransfer Rp 2.500.000 ke rekening {ACC}."]);
    const story = applyReview(withOtp, emptyReviewState()).fields.find((f) => f.key === "scam.narrative")!;
    expect(story.value).toMatch(/^Pelaku meminta kode OTP dan saya mengirimkannya\./);
    expect(story.value).not.toContain("482915");
    const summary = report(withOtp).forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Ringkasan"))!.value;
    expect(summary).not.toContain("482915");
  });
});
