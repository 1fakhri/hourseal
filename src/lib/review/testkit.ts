// Test inputs shared by the U4 and U5 tests: the two demo cases run through the device pipeline (tokenize, the rules
// output standing in for a model where it says "gemini", the review model), and the Check beats answered as the demo
// is walked. Test-only: nothing in the app imports it.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import type { ExtractionResult } from "@/lib/ai/schema";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult, type ReceiptFields } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { digitsOf } from "@/lib/privacy/detect";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { applyReview, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";
import { buildBeats, chooseAmount, chooseMismatch, chooseSuspect, confirmNumbers, confirmSuggested, readStory } from "./beats";

export const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
export const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
export const meta = (country: "in" | "id", tz: string) => ({ country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" });

/** A rules output standing in for a model's result, as runExtraction returns one (rulePayments always set). */
export const asModel = (r: ExtractionResult, provider: "rules" | "gemini"): ExtractionResult =>
  provider === "rules" ? r : { ...r, provider, rulePayments: r.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i))) };

/** The India demo. `misread`: what the receipt's OCR read differently (null: not read), before anything is sent.
 *  `chat`: the export to use instead of the demo's own (a variant of it). */
export function india(
  provider: "rules" | "gemini" = "rules",
  misread: Partial<Record<keyof ReceiptFields, string | null>> = {},
  chat = chatFx("android-in.txt"),
): ReviewInputs {
  const parsed = parseWhatsAppExport(chat, { tz: "Asia/Kolkata" });
  const read = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const receipt: ReceiptFields = { ...read };
  for (const [k, v] of Object.entries(misread) as [keyof ReceiptFields, string | null][]) {
    const f = read[k];
    receipt[k] = v === null ? null : { ...(f ?? { conf: 90 }), value: v };
  }
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  return { x: asModel(rulesExtract(req.body), provider), input: req.body, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}

/** The Indonesia demo. `chat`: the export to use instead of the demo's own (a variant of it). */
export function indonesia(provider: "rules" | "gemini" = "rules", chat = chatFx("android-id.txt")): ReviewInputs {
  const parsed = parseWhatsAppExport(chat, { tz: "Asia/Jakarta" });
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

export function report(inputs: ReviewInputs, s: ReviewState = emptyReviewState()): RenderedPlaybook {
  const view = applyReview(inputs, finish(inputs, s));
  const country = inputs.opts.country;
  return renderPlaybook(country === "in" ? indiaPlaybook : indonesiaPlaybook, view.fields, meta(country, inputs.opts.tz));
}

/** The Indonesia demo as a model result whose free text is `story` and `timeline` (tokens as the model writes them). */
export function indonesiaModel(story: string, timeline: string[]): ReviewInputs {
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
