// UI gate 2, B3: the Indonesian IASC form carries this case's own story or nothing, and a chronology built from the
// parsed messages: Indonesian times, no export artefacts, no one-time code, and the speaker from the structured actor.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAiRequest } from "@/lib/ai/request";
import { rulesExtract } from "@/lib/ai/rules";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { buildReviewFields, type ReviewField } from "@/lib/review/buildFields";
import { formatChronoId } from "@/lib/case/format";
import { indonesiaPlaybook } from "./id";
import { renderPlaybook } from "./render";

const raw = readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__/android-id.txt"), "utf8");
const ocr = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__/bca-receipt.ocr.json"), "utf8")) as OcrResult;
const TZ = "Asia/Jakarta";

function iasc(edit: (fs: ReviewField[]) => ReviewField[] = (x) => x) {
  const parsed = parseWhatsAppExport(raw, { tz: TZ });
  const receipt = parseReceipt(ocr, "ID");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Dewi Lestari", map });
  const x = rulesExtract(req.body);
  const fields = edit(buildReviewFields(x, receipt, map, { tz: TZ, country: "id", messages: parsed.messages }));
  // the chronology read at the report (the user's "I've read it")
  const read = fields.map((f) => (f.key === "scam.timeline" ? { ...f, confirmed: true } : f));
  const meta = { country: "id" as const, role: "victim" as const, tz: TZ, openedAt: "2026-11-20T22:30:00+07:00", chatStart: parsed.messages[0]?.at };
  const form = renderPlaybook(indonesiaPlaybook, read, meta).forms[0];
  const get = (p: string) => form.steps.flatMap((s) => s.fields).find((f) => f.label.startsWith(p))!;
  return { parsed, fields, chron: get("Kronologi"), summary: get("Ringkasan") };
}

describe("IASC chronology (B3)", () => {
  it("is in Indonesian time, from the parsed messages, without media lines, attachments or the OTP", () => {
    const { chron, parsed } = iasc();
    const v = chron.value;
    const otpMsg = parsed.messages.find((m) => m.text.includes("482915"))!;
    expect(v).toContain(`${formatChronoId(otpMsg.at, TZ)}: Saya mengirimkan kode OTP.`);
    expect(formatChronoId(otpMsg.at, TZ)).toBe("20 Nov 2026 pukul 21.19 WIB");
    expect(v).not.toMatch(/\d{1,2}:\d{2} [AP]M/);
    expect(v).not.toContain("482915");
    expect(v).not.toMatch(/Media tidak disertakan|file attached|\[removed\]|\.jpg/);
    // the speaker comes from the actor: the victim is "Saya", the other side carries its marker
    expect(v).toMatch(/Saya menulis: “/);
    expect(v).toMatch(/CS Bank Nusantara \(pihak lain\) menulis: “/);
    for (const line of v.split("\n")) expect(line).toMatch(/^\d{1,2} \w{3} \d{4} pukul \d{2}\.\d{2} WIB: /);
  });
});

describe("IASC summary (B3)", () => {
  it("is blank and needs the user until they confirm this case's own story", () => {
    const { summary } = iasc();
    expect(summary.value).toBe("");
    expect(summary.missing).toBe(true);
  });

  it("carries the user's confirmed story, word for word", () => {
    const story = "Saya ditelepon orang yang mengaku CS Bank Nusantara dan diminta mentransfer uang.";
    const { summary } = iasc((fs) => fs.map((f) => (f.key === "scam.narrative" ? { ...f, value: story, confirmed: true } : f)));
    expect(summary.value).toBe(story);
  });
});
