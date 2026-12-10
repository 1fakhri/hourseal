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
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { applyReview, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";
import { buildBeats, chooseAmount, chooseMismatch, chooseSuspect, confirmNumbers, confirmSuggested, payeeQuestion, readStory } from "./beats";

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

function report(inputs: ReviewInputs): RenderedPlaybook {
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
