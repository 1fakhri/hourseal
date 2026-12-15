import { describe, expect, it } from "vitest";
import type { CaseData } from "./data";
import type { LocalCase, LocalFile } from "@/lib/store/db";
import { answeredOnCheck, caseFileRows, caseName } from "./caseFile";
import { buildBeats, chooseMismatch, confirmNumbers } from "@/lib/review/beats";
import { applyReview, emptyReviewState } from "@/lib/review/model";
import { india, indonesia } from "@/lib/review/testkit";

// 10:04 PM on 20 Nov in Kolkata (UTC+5:30)
const inCase: LocalCase = {
  id: "11111111-2222-4333-8444-555555555555",
  country: "in",
  role: "victim",
  tz: "Asia/Kolkata",
  openedAt: "2026-11-20T16:46:00.000Z",
  scamAt: "2026-11-20T16:34:00.000Z",
  scamAtSource: "user",
  isDemo: true,
  status: "evidence",
};

const file = (name: string, kind: LocalFile["kind"]) => ({ id: name, caseId: inCase.id, kind, name }) as LocalFile;
const data = (over: Partial<CaseData> = {}) => ({ files: [], receipts: [], map: new Map(), packs: [], review: {}, ...over }) as unknown as CaseData;
const dataWithVictim = (victim: string) => data({ chat: { senders: [victim, "Mumbai Cyber Cell"], victim } as CaseData["chat"] });

describe("the case file (the right pane, Case details below 1180)", () => {
  it("home rows for an India case with no extraction", () => {
    const rows = caseFileRows(inCase, undefined, "home");
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["For", "You (the victim)"],
      ["Reporting to", "1930 and cybercrime.gov.in"],
      ["Paid at", "10:04 PM, 20 Nov"],
      ["Time zone", "India (Kolkata)"],
      ["Amount", null],
      ["Paid to", null],
    ]);
    // where a value came from, and what fills a pending one
    expect(rows[2].source).toBe("You told us");
    expect(rows[4].source).toBe("Comes from your receipt");
    expect(rows[5].source).toBe("Comes from your receipt");
  });

  it("evidence rows for the same case with 2 files", () => {
    const rows = caseFileRows(inCase, data({ files: [file("in-chat.zip", "chat_export"), file("in-receipt.png", "receipt")] }), "evidence");
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Files", "2 added"],
      ["Paid at", "10:04 PM, 20 Nov"],
      ["Amount", null],
      ["UTR", null],
      ["Paid to", null],
    ]);
    expect(rows[0].source).toBe("Chat and one receipt");
    expect(rows.slice(2).map((r) => r.source)).toEqual(Array(3).fill("After you extract the details"));
  });

  it("Indonesia and a family member reporting", () => {
    const rows = caseFileRows({ ...inCase, country: "id", role: "family", tz: "Asia/Jakarta" }, undefined, "home");
    expect(rows[0].value).toBe("Someone you're helping");
    expect(rows[1].value).toBe("IASC, the Anti-Scam Centre run by OJK");
    expect(rows[3].value).toBe("Indonesia, western (Jakarta)");
  });

  // V3 Task 5: Check's case file (build.py CF_CHECK). The amount is red while the receipt and the chat disagree, and says
  // what the user chose once they answer. The fields are the Check screen's live view (applyReview).
  it("check rows for the India sample: the amount flagged until the mismatch is answered", () => {
    const inputs = india("rules");
    const beats = buildBeats(inputs, emptyReviewState());
    const open = caseFileRows(inCase, data({ fields: applyReview(inputs, emptyReviewState()).fields }), "check");
    expect(open.map((r) => r.label)).toEqual(["Amount", "Paid at", "UTR", "Paid to", "Your bank", "Scam type"]);
    expect(open[0]).toMatchObject({ value: "₹49,999 or ₹50,000", flag: true, source: "Receipt and chat disagree" });
    expect(open[2]).toMatchObject({ value: "418297365012", mono: true, source: "From your receipt" });
    expect(open[3]).toMatchObject({ value: "secure.helpdesk.mh@okaxis", source: "From your receipt" });
    expect(open[4]).toMatchObject({ label: "Your bank", value: "Kotak Mahindra Bank" });
    expect(open[5].value).toBe("Digital arrest");
    const chose = chooseMismatch(emptyReviewState(), beats.mismatches[0], "receipt");
    const after = caseFileRows(inCase, data({ fields: applyReview(inputs, chose).fields }), "check");
    expect(after[0]).toMatchObject({ label: "Amount", value: "₹49,999", source: "You chose the receipt" });
    expect(after[0].flag).toBeFalsy();
    const chat = caseFileRows(inCase, data({ fields: applyReview(inputs, chooseMismatch(emptyReviewState(), beats.mismatches[0], "chat")).fields }), "check");
    expect(chat[0]).toMatchObject({ value: "₹50,000", source: "Confirmed by you" });
  });

  // fix round 1 (review I-1): a field that needs no confirming is not one the user confirmed. The check rows say where
  // a value came from until the user answers it on Check (the group confirm, an edit, a chosen side)
  it("check rows say where each value came from until the user answers, then 'Confirmed by you'", () => {
    const inputs = india("rules");
    const fresh = emptyReviewState();
    const b0 = buildBeats(inputs, fresh);
    const rows0 = caseFileRows(inCase, data({ fields: b0.view.fields }), "check", answeredOnCheck(b0));
    expect(rows0.find((r) => r.label === "Your bank")).toMatchObject({ value: "Kotak Mahindra Bank", source: "From your receipt" });
    expect(rows0.find((r) => r.label === "Scam type")).toMatchObject({ value: "Digital arrest", source: "From your chat" });
    expect(rows0.find((r) => r.label === "UTR")?.source).toBe("From your receipt");
    expect(rows0.map((r) => r.source)).not.toContain("Confirmed by you");
    // every difference answered with the receipt, then "Yes, these match my receipt"
    let s = fresh;
    for (const m of b0.mismatches) s = chooseMismatch(s, m, "receipt");
    s = confirmNumbers(s, buildBeats(inputs, s));
    const b1 = buildBeats(inputs, s);
    const rows1 = caseFileRows(inCase, data({ fields: b1.view.fields }), "check", answeredOnCheck(b1));
    expect(rows1.find((r) => r.label === "Amount")?.source).toBe("You chose the receipt");
    for (const label of ["UTR", "Paid to", "Your bank"]) expect(rows1.find((r) => r.label === label)?.source, label).toBe("Confirmed by you");
    // the scam type is read at the report, not on Check: still where it came from
    expect(rows1.find((r) => r.label === "Scam type")?.source).toBe("From your chat");
  });

  // T9b fix round 1 (I1): two transfers, the first one's amount still unanswered ("How much did you send here?"). The
  // case file shows each transfer's own row, the open one honestly not confirmed yet, and never the other transfer's
  // values in its place; an Indonesian reference is not a "UTR"
  it("check rows for two transfers with the first amount unanswered: each transfer its own row", () => {
    const idCase: LocalCase = { ...inCase, country: "id", tz: "Asia/Jakarta" };
    const inputs = indonesia("rules");
    const b0 = buildBeats(inputs, emptyReviewState());
    const rows = caseFileRows(idCase, data({ fields: b0.view.fields }), "check", answeredOnCheck(b0));
    expect(rows.map((r) => r.label)).toEqual(["Transfer 1", "Transfer 2", "Paid at", "Reference number", "Paid to", "Your bank", "Scam type"]);
    expect(rows[0]).toMatchObject({ label: "Transfer 1", value: null, source: "Not confirmed yet" });
    expect(rows[1]).toMatchObject({ label: "Transfer 2", value: "Rp 1.500.000", source: "From your receipt" });
    // both references, in transfer order (the first is read from its receipt, so it is not a question)
    expect(rows[3]).toMatchObject({ value: "20261120214135881, 20261120215604217", mono: true, source: "From your receipt" });
    expect(rows.map((r) => r.label)).not.toContain("UTR");
    expect(rows.map((r) => r.label)).not.toContain("Amount");
  });

  it("an Indonesian case's evidence rows call the reference a reference number, not a UTR", () => {
    const rows = caseFileRows({ ...inCase, country: "id", tz: "Asia/Jakarta" }, data(), "evidence");
    expect(rows.map((r) => r.label)).toEqual(["Files", "Paid at", "Amount", "Reference number", "Paid to"]);
  });

  it("names the case after the victim's first name once the picker has one", () => {
    expect(caseName(inCase, dataWithVictim("Meera Iyer"))).toBe("Meera's case");
    expect(caseName(inCase, undefined)).toBe("Your case");
    // a sender that is only a number is no name
    expect(caseName(inCase, dataWithVictim("+91 98200 11223"))).toBe("Your case");
  });
});
