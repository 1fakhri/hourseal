// UI gate 2, M1/M2: "What the AI sees" gives one person one label, a case number [CASE-n] and a reference [REF-n] in
// both countries, and its "Hidden here" counts follow those kinds. The labels come from tokenize(), so the AI gets
// exactly these labels too (the request body is what the panel shows). Expected values come from the fixtures.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { hiddenByKind } from "@/lib/case/aiSees";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import { assertNoRawIdentifiers, tokenize, type TokenMap } from "./tokenize";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASEID = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";

function request(country: "in" | "id") {
  const tz = country === "in" ? "Asia/Kolkata" : "Asia/Jakarta";
  const parsed = parseWhatsAppExport(chatFx(country === "in" ? "android-in.txt" : "android-id.txt"), { tz });
  const receipt = parseReceipt(ocr(country === "in" ? "upi-receipt.ocr.json" : "bca-receipt.ocr.json"), country === "in" ? "IN" : "ID");
  const map: TokenMap = new Map();
  const victim = country === "in" ? "Meera Iyer" : "Dewi Lestari";
  const req = buildAiRequest({ caseId: CASEID, country, messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim, map });
  const label = (raw: string) => [...map].find(([, v]) => v.value === raw)?.[0];
  return { req, map, receipt, victim, label };
}

describe("one person, one label (M1)", () => {
  it("India: Meera Iyer has one label in the chat and on the receipt, though the receipt reads 'Meera lyer'", () => {
    const { req, receipt, victim, label } = request("in");
    expect(receipt?.payer?.value ?? receipt?.payerName?.value).toMatch(/^Meera [lI]yer$/);
    const meera = label(victim)!;
    expect(meera).toMatch(/^\[NAME-\d+\]$/);
    expect(req.body.victimSender).toBe(meera);
    const sentReceipt = Object.values(req.body.receipt);
    expect(sentReceipt).toContain(meera);
    // no second NAME label for her anywhere
    const names = [...new Set([...JSON.stringify(req.body).matchAll(/\[NAME-\d+\]/g)].map((m) => m[0]))];
    expect(names.filter((n) => n !== meera).every((n) => label("Meera lyer") !== n)).toBe(true);
    expect(label("Meera lyer")).toBeUndefined();
  });

  it("Indonesia: 'Ibu Dewi' in the scammer's message is Dewi Lestari's label", () => {
    const { req, victim, label } = request("id");
    const dewi = label(victim)!;
    expect(req.body.chat).toContain(`Ibu ${dewi}`);
    expect(label("Dewi")).toBeUndefined();
  });

  it("a first name is linked only when one full name starts with it", () => {
    const map: TokenMap = new Map();
    const a = tokenize("Rahul Sethi: hi\nRahul Verma: hello\nAsk Rahul", { names: ["Rahul Sethi", "Rahul Verma"], existing: map });
    const [sethi, verma, alone] = a.spans.map((s) => s.token);
    expect(new Set([sethi, verma, alone]).size).toBe(3);
    // and the other way round: a first name seen first takes the full name that follows
    const b = tokenize("Hello Meera. Meera Iyer replied.", { names: ["Meera Iyer"] });
    expect(b.text).toBe("Hello [NAME-1]. [NAME-1] replied.");
  });

  it("the phone pane keeps each occurrence's own words", () => {
    const { req } = request("id");
    expect(req.chat.raws).toContain("Dewi");
    expect(req.chat.raws).toContain("Dewi Lestari");
    expect(req.chat.raws!.length).toBe([...req.body.chat.matchAll(/\[[A-Z]+-\d+\]/g)].length);
  });
});

describe("case numbers and references (M1, M2)", () => {
  it("India: the FIR number is [CASE-n] with the whole 'MCC/2026/11842' inside; the UTR is [REF-n]", () => {
    const { req, map, label } = request("in");
    const fir = label("MCC/2026/11842")!;
    expect(fir).toMatch(/^\[CASE-\d+\]$/);
    expect(req.body.chat).toContain(`FIR No. ${fir} is registered.`);
    expect(req.body.chat).not.toContain("MCC/");
    const utr = label("418297365012")!;
    expect(utr).toMatch(/^\[REF-\d+\]$/);
    expect(req.body.receipt.ref).toBe(utr);
    expect([...map.values()].some((v) => v.kind === "ACC" && v.value.includes("11842"))).toBe(false);
  });

  it("Indonesia: the receipt's reference is [REF-n]; a police report number is [CASE-n]", () => {
    const { req, receipt } = request("id");
    expect(receipt?.ref?.value).toBeTruthy();
    expect(req.body.receipt.ref).toMatch(/^\[REF-\d+\]$/);
    const lp = tokenize("Nomor laporan LP/B/2026/1120/88 sudah dibuat", { names: [] });
    expect(lp.text).toBe("Nomor laporan [CASE-1] sudah dibuat");
    expect(lp.map.get("[CASE-1]")?.value).toBe("LP/B/2026/1120/88");
  });

  it("the guard still holds on everything sent", () => {
    for (const c of ["in", "id"] as const) {
      const { req } = request(c);
      expect(() => assertNoRawIdentifiers(req.body.chat)).not.toThrow();
      for (const v of Object.values(req.body.receipt)) expect(() => assertNoRawIdentifiers(v as string)).not.toThrow();
    }
  });
});

describe("'Hidden here' counts follow the kinds", () => {
  it("India: one case number, no account for it; references counted as references", () => {
    const { req } = request("in");
    const by = hiddenByKind([req.body.chat, ...Object.values(req.body.receipt).map(String)]);
    expect(by.get("CASE")).toBe(1);
    expect(by.get("REF")).toBe(1);
    expect(by.get("UTR")).toBeUndefined();
    // the chat's one account (50100482916375) and nothing else
    expect(by.get("ACC")).toBe(1);
    // Meera, the scammer's sender name, Inspector Rathore and the receipt's payee: one each
    const names = new Set([...req.body.chat.matchAll(/\[NAME-\d+\]/g), ...Object.values(req.body.receipt).join(" ").matchAll(/\[NAME-\d+\]/g)].map((m) => m[0]));
    expect(by.get("NAME")).toBe(names.size);
  });

  it("each label once, whatever it repeats", () => {
    expect(Object.fromEntries(hiddenByKind(["[NAME-1] [NAME-1] [CASE-1]", "[NAME-1] [REF-2]"]))).toEqual({ NAME: 1, CASE: 1, REF: 1 });
  });
});
