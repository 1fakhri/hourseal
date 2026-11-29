// F3 round 2 addendum: what survives the 30-suspect cap. The model can be steered by the chat, so the rules'
// payment destinations and the rules' own finds are protected; the case-number hint never moves anything.
import { describe, expect, it } from "vitest";
import { mergeRuleSuspects } from "./extract";
import { rankSuspects } from "./rank";
import type { ModelOutput } from "./schema";

type Sus = ModelOutput["suspects"][number];
const acc = (n: number, ids = [`m${n + 2}`]): Sus => ({ token: `[ACC-${n}]`, kind: "ACC", sourceIds: ids });
const base: Omit<ModelOutput, "suspects" | "payments"> = { scamType: "other", tactic: "Asked.", narrative: "I paid.", timeline: [] };

describe("mergeRuleSuspects keeps the rules' finds when the model is steered", () => {
  it("30 model decoys and no payment; the rules paid [UPI-1] and found 3 more: all 4 kept", () => {
    const model: ModelOutput = { ...base, payments: [], suspects: Array.from({ length: 30 }, (_, i) => acc(i + 1, ["m1"])) };
    const rules = {
      payments: [{ amount: "5000", currency: "INR" as const, toToken: "[UPI-1]", sourceIds: ["m40"] }],
      suspects: [
        { token: "[UPI-1]", kind: "UPI" as const, sourceIds: ["m39"] },
        { token: "[ACC-90]", kind: "ACC" as const, sourceIds: ["m38"] },
        { token: "[PH-1]", kind: "PH" as const, sourceIds: ["m37"] },
        { token: "[NAME-4]", kind: "NAME" as const, sourceIds: ["m36"] },
      ],
    };
    const out = mergeRuleSuspects(model, rules);
    expect(out.suspects).toHaveLength(30);
    for (const t of ["[UPI-1]", "[ACC-90]", "[PH-1]", "[NAME-4]"]) expect(out.suspects.map((s) => s.token), t).toContain(t);
    expect(out.suspects[0].token).toBe("[UPI-1]"); // the rules' payment destination comes first
  });

  it("a receipt-linked identifier from the rules (OCR side) is kept too", () => {
    const model: ModelOutput = { ...base, payments: [], suspects: Array.from({ length: 30 }, (_, i) => acc(i + 1, ["m1"])) };
    const rules = { payments: [], suspects: [{ token: "[NAME-7]", kind: "NAME" as const, sourceIds: ["receipt.payeeName"] }] };
    expect(mergeRuleSuspects(model, rules).suspects.map((s) => s.token)).toContain("[NAME-7]");
  });
});

describe("the case-number hint is not a sort key", () => {
  it("40 case-like accounts, one UPI and the receipt payee: the UPI and the payee are always kept", () => {
    const list: Sus[] = [...Array.from({ length: 40 }, (_, i) => acc(i + 1, ["m2"])), { token: "[UPI-1]", kind: "UPI", sourceIds: ["m5"] }, { token: "[NAME-3]", kind: "NAME", sourceIds: ["receipt.payeeName"] }];
    // (the 40 accounts are all written after a case keyword; the hint is not even an input to the ranking)
    const kept = rankSuspects(list, { payTo: [] }).slice(0, 30).map((s) => s.token);
    expect(kept).toContain("[UPI-1]");
    expect(kept).toContain("[NAME-3]");
  });

  it("rankSuspects takes no case-number hint at all", () => {
    // @ts-expect-error caseLike is not an option: the hint only changes the review wording
    rankSuspects([acc(1)], { payTo: [], caseLike: new Set(["[ACC-1]"]) });
  });
});
