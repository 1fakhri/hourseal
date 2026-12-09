// F3 round 2 (controller ruling): case-likeness is a HINT. UI gate 2 (lead ruling) adds one token kind: a case number
// written the way police write one, with slashes ("FIR No. MCC/2026/11842"), is [CASE-n] (a bank account never has a
// slash). Every other case-number-shaped identifier is tokenized exactly as before F3 (ACC / PH / NIK by length and
// context); `caseLike` is device-side metadata in the token map; a CASE token is still a suspect row; suspect-ness and paid-to are as for any account; the review asks "This may be a case number, not a bank
// account. Is it the scammer's?" unless the money went to it; and the 30-suspect cap keeps payment destinations.
// The reviewer's probes (probe-f3r/probes/esc.ts, esc2.ts, flood.ts, flood2.ts) are the cases below.
import { describe, expect, it } from "vitest";
import { mergeRuleSuspects } from "@/lib/ai/extract";
import { buildAiRequest } from "@/lib/ai/request";
import { rulesExtract } from "@/lib/ai/rules";
import type { ExtractionInput, ExtractionResult, ModelOutput } from "@/lib/ai/schema";
import { parseModelOutput, referenceContext } from "@/lib/ai/validate";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import { CASE_LIKE_REASON } from "@/lib/review/buildFields";
import { applyReview, emptyReviewState } from "@/lib/review/model";
import { detect } from "./detect";
import { TOKEN_KINDS } from "./tokens";
import type { TokenMap } from "./tokenize";

const CASEID = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const KEYS = ["amount", "currency", "time", "ref", "payee", "payer", "bank", "account", "payeeName", "payerName", "payerBank", "payerAccount"] as const;
const rec = (o: Partial<Record<(typeof KEYS)[number], string>>): ReceiptFields =>
  Object.fromEntries(KEYS.map((k) => [k, o[k] ? { value: o[k] } : null])) as unknown as ReceiptFields;
const H = (s: string, t = "21:41") => `20/11/2026, ${t} - Officer Desk: ${s}`;
const V = (s: string, t = "21:45") => `20/11/2026, ${t} - Asha Rao: ${s}`;
const pay = V("I have transferred ₹5,000");
const EMPTY = { scamType: "other", tactic: "Asked for money.", narrative: "I was asked to pay.", timeline: [], payments: [], suspects: [] };

type Row = { value: string; token?: string; ask: boolean; reason?: string };
function run(
  lines: string[],
  o: { country?: "in" | "id"; victim?: string; receipt?: ReceiptFields; model?: (tok: (digits: string) => string, byValue: (raw: string) => string) => object } = {},
) {
  const country = o.country ?? "in";
  const tz = country === "id" ? "Asia/Jakarta" : "Asia/Kolkata";
  const parsed = parseWhatsAppExport(lines.join("\n"), { tz });
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASEID, country, messages: parsed.messages, senders: parsed.senders, receipts: [o.receipt ?? null], victim: o.victim, map });
  const input = req.body as ExtractionInput;
  const tok = (digits: string) => [...map].find(([, v]) => v.value.replace(/\D/g, "") === digits)?.[0] ?? "[none]";
  const byValue = (raw: string) => [...map].find(([, v]) => v.value === raw)?.[0] ?? "[none]";
  const rules = rulesExtract(input);
  const pm = parseModelOutput(JSON.stringify(o.model ? o.model(tok, byValue) : EMPTY), referenceContext(input));
  if (!pm.ok) throw new Error(`model output rejected: ${pm.reason}`);
  const merged: ExtractionResult = { ...mergeRuleSuspects(pm.value, rules), provider: "gemini" };
  const review = (x: ExtractionResult): Row[] => {
    const v = applyReview({ x, receipts: o.receipt ? [{ fileId: "r1", fields: o.receipt }] : [], map, opts: { tz, country, messages: parsed.messages } }, emptyReviewState());
    return v.fields
      .filter((f) => f.key.startsWith("suspect.") && f.key !== "suspect.name")
      .map((f) => ({ value: f.value, token: v.tokens.get(f.id), ask: v.needsReview.has(f.id), reason: f.reason }));
  };
  return { map, input, tok, rules, model: pm.value as ModelOutput, merged, rows: { rules: review(rules), model: review(merged) } };
}
const digits = (s: string) => s.replace(/\D/g, "");
const rowFor = (rows: Row[], d: string) => rows.find((r) => digits(r.value) === d);

describe("case numbers (UI gate 2 ruling: [CASE-n]; an account is never one)", () => {
  it("a slash-style case number is a CASE token with its prefix inside; an account-shaped one keeps its kind", () => {
    expect(TOKEN_KINDS as readonly string[]).toContain("CASE");
    const fir = detect("FIR No. MCC/2026/11842 is registered.");
    expect(fir.map((d) => [d.kind, d.raw])).toEqual([["CASE", "MCC/2026/11842"]]);
    expect(detect("Laporan polisi LP/B/2026/1120/88 sudah dibuat").map((d) => [d.kind, d.raw])).toEqual([["CASE", "LP/B/2026/1120/88"]]);
    // no slash: written like an account, so tokenized as before (a scammer can't hide an account behind "case no")
    expect(detect("Case number 50100123456789").map((d) => d.kind)).toEqual(["ACC"]);
    expect(detect("case no 9876543210").map((d) => d.kind)).toEqual(["PH"]);
    expect(detect("laporan nomor 3171234567890001").map((d) => d.kind)).toEqual(["NIK"]);
    // a slash number with no case keyword is not a case number
    expect(detect("send to 2026/118421 now").map((d) => d.kind)).toEqual(["ACC"]);
  });

  it("the AI gets [CASE-n]; the device keeps the hint", () => {
    const r = run(["20/11/2026, 21:40 - Officer Desk: Hello", H("FIR No. MCC/2026/11842 is registered."), pay], { victim: "Asha Rao" });
    const fir = r.tok("202611842");
    expect(fir).toMatch(/^\[CASE-\d+\]$/);
    expect(r.map.get(fir)).toMatchObject({ kind: "CASE", value: "MCC/2026/11842", caseLike: true });
    expect(r.input.chat).toContain(`FIR No. ${fir} is registered.`);
    expect(JSON.stringify(r.input)).not.toMatch(/caseLike|MCC/);
  });

  it("the case number is still a suspect row for the user to decide, with the plain case-number question", () => {
    const r = run(["20/11/2026, 21:40 - Officer Desk: Hello", H("FIR No. MCC/2026/11842 is registered."), pay], { victim: "Asha Rao" });
    for (const rows of [r.rows.rules, r.rows.model]) {
      const row = rowFor(rows, "202611842")!;
      expect(row).toMatchObject({ ask: true, reason: CASE_LIKE_REASON, value: "MCC/2026/11842" });
    }
    expect(CASE_LIKE_REASON).toBe("This may be a case number, not a bank account. Is it the scammer's?");
  });

  it("an account-shaped number after a case keyword keeps the F3 hint: an account token, asked about", () => {
    const r = run(["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789."), pay], { victim: "Asha Rao" });
    const acc = r.tok("50100123456789");
    expect(acc).toMatch(/^\[ACC-\d+\]$/);
    expect(r.map.get(acc)?.caseLike).toBe(true);
    expect(rowFor(r.rows.model, "50100123456789")).toMatchObject({ ask: true, reason: CASE_LIKE_REASON });
  });
});

describe("reviewer probes: every account the scammer mentions is a suspect", () => {
  const ACC = "50100123456789";
  const cases: Array<[string, string[], Parameters<typeof run>[1]]> = [
    ["A newline inside one message", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789.\nTransfer the fee here."), pay], { victim: "Asha Rao" }],
    ["A newline, no victim given", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789.\nTransfer the fee here."), pay], {}],
    ["B pay word in the next message", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789."), H("Transfer the ₹5,000 fee there now.", "21:42"), pay], { victim: "Asha Rao" }],
    ["D1 the victim quotes the scammer's case no", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Your case number 50100123456789"), V("I have transferred ₹5,000 for case no 50100123456789")], { victim: "Asha Rao" }],
    ["D2 the case no only in the victim's line", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Pay the fee to the number I gave on the call"), V("I have transferred ₹5,000 to case no 50100123456789")], { victim: "Asha Rao" }],
    ["F the scammer is mis-picked as the victim", ["20/11/2026, 21:39 - Officer Desk: I have transferred ₹1 to verify you", H("Case number 50100123456789."), H("Transfer the fee there", "21:42"), pay], {}],
    ["E the receipt's payee account is the case no", ["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789.\nTransfer the fee here."), pay], {
      victim: "Asha Rao",
      receipt: rec({ amount: "₹5,000", currency: "INR", time: "20/11/2026 21:44", account: ACC, payeeName: "Ravi Kumar", ref: "418297365012" }),
    }],
    ...[
      "Transfer the fee to case number 50100123456789",
      "Pay to Case No. 50100123456789 now",
      "Case number 50100123456789 - transfer the fee",
      "Case number 50100123456789; use it for the fee",
      "Case no 50100123456789 (send ₹5000)",
      "case no. 50100123456789 → payment",
      "case #50100123456789 is your refund account",
      "Case number 50100123456789. Transfer the fee here.",
      // the earlier rounds' escape tests (strict prefix, demotion): all simply suspects now
      "case fee, transfer to account 50100123456789",
      "complaint closed, pay 50100123456789 now",
      "case no. pay/50100123456789",
    ].map((s): [string, string[], Parameters<typeof run>[1]] => [`pre/post pay word: ${s}`, ["20/11/2026, 21:40 - Officer Desk: Hello", H(s), pay], { victim: "Asha Rao" }]),
  ];
  for (const [label, lines, o] of cases) {
    it(label, () => {
      const r = run(lines, o);
      expect(rowFor(r.rows.rules, ACC), "rules").toBeDefined();
      expect(rowFor(r.rows.model, ACC), "model + rules merge").toBeDefined();
      // one row per account: no second token for the same digits
      expect(r.rows.model.filter((x) => digits(x.value) === ACC)).toHaveLength(1);
    });
  }

  it("the same digits as a case no and later as an account: one suspect row", () => {
    for (const [a, b] of [
      ["case no 50100123456789 is open", "send to account 50100123456789 now"],
      ["nomor laporan 50100123456789 sudah dibuat", "kirim ke rekening 50100123456789 sekarang"],
    ]) {
      const r = run(["20/11/2026, 21:40 - Officer Desk: Hello", H(a), H(b, "21:42"), pay], { victim: "Asha Rao" });
      for (const rows of [r.rows.rules, r.rows.model]) expect(rows.filter((x) => digits(x.value) === "50100123456789")).toHaveLength(1);
    }
  });

  it("C Indonesian: case words before and after", () => {
    for (const s of ["Nomor laporan 1234567890, silakan transfer biaya", "Kirim biaya ke nomor laporan 1234567890", "Nomor laporan 1234567890. Transfer biayanya ke sini."]) {
      const r = run(["20/11/2026 21.40 - Polisi Desk: Halo", `20/11/2026 21.41 - Polisi Desk: ${s}`, "20/11/2026 21.45 - Dewi Lestari: Sudah saya transfer Rp 500.000"], { country: "id", victim: "Dewi Lestari" });
      expect(rowFor(r.rows.rules, "1234567890"), s).toBeDefined();
      expect(rowFor(r.rows.model, "1234567890"), s).toBeDefined();
    }
  });

  it("B + the model says the money went to it: a payment destination, never asked as a case number", () => {
    const r = run(["20/11/2026, 21:40 - Officer Desk: Hello", H("Case number 50100123456789."), H("Transfer the ₹5,000 fee there now.", "21:42"), pay], {
      victim: "Asha Rao",
      model: (tok) => ({ ...EMPTY, payments: [{ amount: "5000", currency: "INR", toToken: tok(ACC), sourceIds: ["m4"] }], suspects: [{ token: tok(ACC), sourceIds: ["m2"] }] }),
    });
    expect(r.model.payments[0].toToken).toBe(r.tok(ACC));
    const row = rowFor(r.rows.model, ACC)!;
    expect(row.reason ?? "").not.toContain("case number");
    expect(row.ask).toBe(false);
  });
});

describe("the 30-suspect cap keeps the payment destination (flood)", () => {
  const flood = (n: number) => Array.from({ length: n }, (_, i) => `case no ${50100000000000 + i * 1111}`).join(", ");
  for (const n of [29, 32, 40]) {
    it(`${n} case numbers in one message, then the UPI that was paid`, () => {
      const lines = ["20/11/2026, 21:40 - Officer Desk: Hello", H(`Your linked cases: ${flood(n)}`), H("pay the fee to secure.desk@okaxis", "21:42"), pay];
      for (const receipt of [undefined, rec({ amount: "₹5,000", currency: "INR", payee: "secure.desk@okaxis" })]) {
        const r = run(lines, {
          victim: "Asha Rao",
          receipt,
          model: (_t, byValue) => ({
            ...EMPTY,
            payments: [{ amount: "5000", currency: "INR", toToken: byValue("secure.desk@okaxis"), sourceIds: ["m4"] }],
            suspects: [{ token: byValue("secure.desk@okaxis"), sourceIds: ["m3"] }],
          }),
        });
        const upi = [...r.map].find(([, v]) => v.kind === "UPI")![0];
        expect(r.model.suspects.some((s) => s.token === upi), "validate").toBe(true);
        expect(r.merged.suspects.some((s) => s.token === upi), "merge").toBe(true);
        expect(r.rules.suspects.some((s) => s.token === upi), "rules").toBe(true);
        expect(r.merged.suspects.length).toBeLessThanOrEqual(30);
        for (const rows of [r.rows.rules, r.rows.model]) expect(rows.some((x) => x.value.includes("okaxis"))).toBe(true);
        // a model-only UPI (the rules missed it) survives the merge too
        const m2 = mergeRuleSuspects(r.model, { payments: [], suspects: r.rules.suspects.filter((s) => s.token !== upi) });
        expect(m2.suspects.some((s) => s.token === upi)).toBe(true);
      }
    });
  }
});

describe("the hint never takes a question away (reviewer's G probes, probe-f3r2/probes/d3b.ts)", () => {
  const lines = (s: string) => ["20/11/2026, 21:40 - Officer Desk: Hello", H("Pay the fee to the number I gave on the call"), V(s)];
  const paid = (tok: (d: string) => string) => ({
    ...EMPTY,
    payments: [{ amount: "5000", currency: "INR", toToken: tok("50100123456789"), sourceIds: ["m3"] }],
    suspects: [{ token: tok("50100123456789"), sourceIds: ["m3"] }],
  });
  it("G1 the victim's own line names the account: asked", () => {
    const r = run(lines("I have transferred ₹5,000 to 50100123456789"), { victim: "Asha Rao", model: paid });
    for (const rows of [r.rows.rules, r.rows.model]) expect(rowFor(rows, "50100123456789")).toMatchObject({ ask: true });
  });
  it("G2 the same, after 'case no': still asked, with the generic question (the money went there)", () => {
    const r = run(lines("I have transferred ₹5,000 to case no 50100123456789"), { victim: "Asha Rao", model: paid });
    for (const rows of [r.rows.rules, r.rows.model]) {
      const row = rowFor(rows, "50100123456789")!;
      expect(row.ask).toBe(true);
      expect(row.reason ?? "").not.toContain("case number");
    }
  });
  it("G3 'transferred ₹5,000 for ack no …' (rules): asked", () => {
    const r = run(lines("I have transferred ₹5,000 for ack no 31411250012345"), { victim: "Asha Rao" });
    expect(rowFor(r.rows.rules, "31411250012345")).toMatchObject({ ask: true });
  });
});
