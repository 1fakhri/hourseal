import { describe, expect, it } from "vitest";
import type { CaseData } from "./data";
import type { LocalCase, LocalFile } from "@/lib/store/db";
import { caseFileRows, caseName } from "./caseFile";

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

  it("names the case after the victim's first name once the picker has one", () => {
    expect(caseName(inCase, dataWithVictim("Meera Iyer"))).toBe("Meera's case");
    expect(caseName(inCase, undefined)).toBe("Your case");
    // a sender that is only a number is no name
    expect(caseName(inCase, dataWithVictim("+91 98200 11223"))).toBe("Your case");
  });
});
