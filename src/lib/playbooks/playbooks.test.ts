import { describe, expect, it } from "vitest";
import type { ReviewField, FieldKey } from "@/lib/review/buildFields";
import { renderPlaybook, BLANK } from "./render";
import { indiaPlaybook } from "./in";
import { indonesiaPlaybook } from "./id";

let n = 0;
const fld = (key: FieldKey, value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
  id: `${key}:${++n}`,
  key,
  label: key,
  value,
  source: { kind: "user" },
  status: "ok",
  confirmed: true,
  ...extra,
});

const inMeta = {
  country: "in" as const,
  role: "victim" as const,
  tz: "Asia/Kolkata",
  openedAt: "2026-11-20T22:30:00+05:30",
  timeline: [{ at: "2026-11-20T21:40:00+05:30", actor: "victim", summary: "Paid the caller" }],
};
const inFields = (): ReviewField[] => [
  fld("payment.amount", "50000"),
  fld("payment.time", "2026-11-20T21:41:00+05:30"),
  fld("payment.ref", "418297365012"),
  fld("suspect.upi", "rbi.safecustody@oksbi"),
  fld("suspect.account", "50100123456789"),
  fld("suspect.bank", "HDFC Bank"),
  fld("suspect.phone", "+919876543210"),
  fld("victim.account", "XXXX1234"),
  fld("victim.bank", "HDFC Bank"),
  fld("scam.type", "Digital arrest", { code: "digital_arrest" }),
  fld("scam.narrative", "A caller said I was under digital arrest and told me to pay."),
];

// U7 N1: the portal field was labelled "How the fraud began (call / WhatsApp / SMS / app)" but held the scam type
// ("Digital arrest"), so label and value disagreed.
describe("India portal: the scam-type field's label matches its value", () => {
  const field = () => {
    const r = renderPlaybook(indiaPlaybook, inFields(), inMeta);
    return r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.value === "Digital arrest")!;
  };
  it("is labelled as a type of fraud, not as a channel", () => {
    const f = field();
    expect(f).toBeTruthy();
    expect(f.label).toMatch(/type of (fraud|scam)/i);
    expect(f.label).not.toMatch(/began|WhatsApp|SMS|call \//i);
  });
  it("no portal field claims a channel while holding the scam type", () => {
    const all = renderPlaybook(indiaPlaybook, inFields(), inMeta).forms[0].steps.flatMap((s) => s.fields);
    expect(all.filter((f) => /WhatsApp|SMS/.test(f.label)).map((f) => f.value)).not.toContain("Digital arrest");
  });
});

describe("India playbook", () => {
  it("the bank letter names the bank, and one payment is singular (UI gate 2, m7)", () => {
    const one = renderPlaybook(indiaPlaybook, inFields(), inMeta).letters.find((l) => l.id === "bank-letter")!.text;
    expect(one).toContain("To,\nThe Branch Manager, HDFC Bank\n");
    expect(one).toContain("Subject: Complaint about an unauthorised transaction of ₹50,000.");
    const two = [...inFields(), fld("payment.amount", "30000"), fld("payment.time", "2026-11-20T21:50:00+05:30")];
    expect(renderPlaybook(indiaPlaybook, two, inMeta).letters.find((l) => l.id === "bank-letter")!.text).toContain("unauthorised transactions totalling ₹80,000");
    const noBank = inFields().filter((f) => f.key !== "victim.bank");
    expect(renderPlaybook(indiaPlaybook, noBank, inMeta).letters.find((l) => l.id === "bank-letter")!.text).toContain("To,\nThe Branch Manager\n");
  });

  it("fills every call-card line from a fixture case", () => {
    const r = renderPlaybook(indiaPlaybook, inFields(), inMeta);
    expect(r.callCard?.number).toBe("1930");
    const lines = r.callCard!.lines;
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.every((l) => !l.missing)).toBe(true);
    const text = lines.map((l) => l.text).join("\n");
    expect(text).toContain("I was cheated of ₹50,000 at 9:41 PM today.");
    expect(text).toContain("418297365012");
    expect(text).toContain("rbi.safecustody@oksbi");
    expect(text).toContain("50100123456789");
    // a masked account is said by the digits it ends in, never as "XXXX1234" (U5 fix round 1)
    expect(text).toContain("My bank account number ends in 1234.");
    expect(text).not.toContain("XXXX1234");
    expect(text).toContain("My bank is HDFC Bank.");
    expect(text).not.toContain(BLANK);
  });

  it("call card shows a fill-in My bank is ___ line, marked missing, when the bank is unknown", () => {
    const fs = inFields().map((f) => (f.key === "victim.bank" ? { ...f, value: "", confirmed: false } : f));
    const line = renderPlaybook(indiaPlaybook, fs, inMeta).callCard!.lines.find((l) => l.text.startsWith("My bank is"))!;
    expect(line.text).toBe(`My bank is ${BLANK}.`);
    expect(line.missing).toBe(true);
  });

  it("has portal fields, a bank letter with placeholders, and deadlines", () => {
    const r = renderPlaybook(indiaPlaybook, inFields(), inMeta);
    const portal = r.forms[0];
    expect(portal.notes?.join(" ")).toContain("The portal will text a code to your phone; have it nearby.");
    expect(portal.notes?.join(" ")).not.toMatch(/could not walk|OTP/);
    const vals = portal.steps.flatMap((s) => s.fields.map((f) => f.value)).join("\n");
    expect(vals).toContain("418297365012");
    const letter = r.letters.find((l) => l.id === "bank-letter")!;
    expect(letter.text).toContain("{{verifyUrl}}");
    expect(letter.text).toContain("Evidence pack sealed at {{sealedAt}} (independent timestamp)");
    expect(letter.text).toContain("₹50,000");
    expect(r.deadlines.map((d) => d.id)).toEqual(["portal-24h", "bank-3wd"]);
    expect(r.deadlines[0].due).toBe(new Date("2026-11-21T22:30:00+05:30").toISOString());
    expect(r.uploadLimitBytes).toBe(5 * 1024 * 1024);
  });

  it("uses the receipt amount and a note when a mismatch is unresolved", () => {
    const fs = inFields();
    fs[0] = fld("payment.amount", "49999.00", {
      status: "mismatch",
      confirmed: false,
      reason: "The receipt says ₹49,999; the chat says ₹50,000",
    });
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    expect(r.callCard!.lines[0].text).toContain("₹49,999");
    expect(r.callCard!.lines[0].note).toContain("receipt");
  });

  it("unfilled values are a blank to fill in, never a UI string, and the line is marked", () => {
    const fs = inFields().filter((f) => f.key !== "payment.ref" && f.key !== "suspect.upi" && f.key !== "suspect.account");
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    const utr = r.callCard!.lines.find((l) => l.text.includes("transaction ID"))!;
    expect(utr.missing).toBe(true);
    expect(utr.text).toBe(`The transaction ID / UTR is ${BLANK}.`);
    const payee = r.callCard!.lines.find((l) => l.text.startsWith("I paid to"))!;
    expect(payee.missing).toBe(true);
    const refField = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.includes("UTR"))!;
    expect(refField.missing).toBe(true);
    expect(refField.value).toBe("");
    expect(r.letters[0].missing).toBe(true);
    expect(r.letters[0].needs).toContain("the UTR (transaction ID)");
    expect(r.letters[0].text).not.toMatch(/Not found|check your receipt/);
  });

  it("lists every suspect UPI on the call card", () => {
    const fs = [...inFields(), fld("suspect.upi", "second@ybl")];
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    const payee = r.callCard!.lines.find((l) => l.text.startsWith("I paid to"))!.text;
    expect(payee).toContain("rbi.safecustody@oksbi");
    expect(payee).toContain("second@ybl");
  });
});

describe("India playbook: several payments, deadlines, notes", () => {
  const twoPay = (): ReviewField[] => [
    fld("payment.amount", "50000", { payIdx: 0 }),
    fld("payment.time", "2026-11-20T21:41:00+05:30", { payIdx: 0 }),
    fld("payment.ref", "418297365012", { payIdx: 0 }),
    fld("payment.amount", "30000", { payIdx: 1 }),
    fld("payment.time", "2026-11-20T21:55:00+05:30", { payIdx: 1 }),
    fld("payment.ref", "418297365099", { payIdx: 1 }),
    fld("suspect.upi", "first@oksbi", { payIdxs: [0] }),
    fld("suspect.upi", "second@ybl", { payIdxs: [1] }),
    fld("victim.account", "XXXX1234"),
    fld("victim.bank", "HDFC Bank"),
    fld("suspect.bank", "SBI"),
    fld("scam.narrative", "They told me to pay twice."),
  ];

  it("call card says N payments totalling the sum and keeps each UTR next to its own payee", () => {
    const lines = renderPlaybook(indiaPlaybook, twoPay(), inMeta).callCard!.lines;
    const text = lines.map((l) => l.text).join("\n");
    expect(text).toContain("2 payments totalling ₹80,000");
    expect(text).toContain("The first was ₹50,000 at 9:41 PM today");
    const p1 = lines.find((l) => l.text.startsWith("Payment 1. I paid to"))!.text;
    const p2 = lines.find((l) => l.text.startsWith("Payment 2. I paid to"))!.text;
    expect(p1).toContain("first@oksbi");
    expect(p1).not.toContain("second@ybl");
    expect(p2).toContain("second@ybl");
    expect(text.indexOf("418297365012")).toBeLessThan(text.indexOf("first@oksbi"));
    expect(text.indexOf("first@oksbi")).toBeLessThan(text.indexOf("418297365099"));
    expect(text.indexOf("418297365099")).toBeLessThan(text.indexOf("second@ybl"));
    expect(text).not.toContain("written complaint");
  });

  it("portal repeats the transaction rows and the bank letter lists every payment", () => {
    const r = renderPlaybook(indiaPlaybook, twoPay(), inMeta);
    const steps = r.forms[0].steps;
    const tx = steps.filter((s) => s.title.includes("Transaction details"));
    expect(tx).toHaveLength(2);
    expect(tx[0].title).toContain("1 of 2");
    const v = (st: (typeof steps)[number]) => st.fields.map((f) => f.value).join("\n");
    expect(v(tx[0])).toContain("418297365012");
    expect(v(tx[0])).toContain("₹50,000");
    expect(v(tx[0])).toContain("first@oksbi");
    expect(v(tx[1])).toContain("418297365099");
    expect(v(tx[1])).toContain("₹30,000");
    const letter = r.letters[0].text;
    expect(letter).toContain("418297365012");
    expect(letter).toContain("418297365099");
    expect(letter).toContain("₹30,000");
    expect(letter).toContain("₹80,000");
  });

  it("portal suspect fields are raw values, one per field, no prefix", () => {
    const r = renderPlaybook(indiaPlaybook, [...inFields(), fld("suspect.upi", "second@ybl")], inMeta);
    const sus = r.forms[0].steps.find((s) => s.title === "Suspect details")!.fields;
    const vals = sus.map((f) => f.value);
    expect(vals).toContain("rbi.safecustody@oksbi");
    expect(vals).toContain("second@ybl");
    expect(vals).toContain("50100123456789");
    expect(vals.some((x) => x.startsWith("UPI ID") || x.startsWith("account"))).toBe(false);
  });

  it("24 h counts from calledAt when set, else from opening with the fallback label", () => {
    const withCall = renderPlaybook(indiaPlaybook, inFields(), { ...inMeta, calledAt: "2026-11-20T23:00:00+05:30" });
    expect(withCall.deadlines[0].due).toBe(new Date("2026-11-21T23:00:00+05:30").toISOString());
    expect(withCall.deadlines[0].label).toContain("1930 call");
    const without = renderPlaybook(indiaPlaybook, inFields(), inMeta);
    expect(without.deadlines[0].label).toContain("1930 call");
    expect(without.deadlines[0].pending).toBe(true);
    expect(withCall.deadlines[0].pending).toBeUndefined();
  });

  it("bank-3wd: scamAt first, else the earliest payment time, else approximate from opening", () => {
    const bank = (fs: ReviewField[], meta: typeof inMeta & { scamAt?: string }) =>
      renderPlaybook(indiaPlaybook, fs, meta).deadlines.find((d) => d.id === "bank-3wd")!;
    // earliest payment time (Fri 21:41 IST) + 3 working days = Wed 21:41, not derived from openedAt (22:30)
    const fromPay = bank(inFields(), inMeta);
    expect(fromPay.due).toBe(new Date("2026-11-25T21:41:00+05:30").toISOString());
    expect(fromPay.approx).toBeFalsy();
    expect(bank(inFields(), { ...inMeta, scamAt: "2026-11-19T10:00:00+05:30" }).due).toBe(
      new Date("2026-11-24T10:00:00+05:30").toISOString(),
    );
    const none = bank(inFields().filter((f) => f.key !== "payment.time"), inMeta);
    expect(none.approx).toBe(true);
    expect(none.label.toLowerCase()).toContain("about");
  });

  it("an unresolved mismatch is listed above the bank letter, not written into it", () => {
    const fs = inFields().map((f) =>
      f.key === "payment.amount"
        ? { ...f, value: "49999.00", status: "mismatch" as const, confirmed: false, reason: "The receipt says ₹49,999; the chat says ₹50,000" }
        : f,
    );
    const letter = renderPlaybook(indiaPlaybook, fs, inMeta).letters[0];
    expect(letter.needs).toContain("Check the amount: The receipt says ₹49,999; the chat says ₹50,000");
    expect(letter.text).not.toContain("please check");
    expect(letter.text).not.toContain("The receipt says");
  });
});

describe("Indonesia playbook", () => {
  const idMeta = {
    country: "id" as const,
    role: "family" as const,
    tz: "Asia/Jakarta",
    openedAt: "2026-11-20T22:00:00+07:00",
    timeline: [{ at: "2026-11-20T20:00:00+07:00", actor: "victim", summary: "Transfer ke rekening penipu" }],
  };
  const idFields = (): ReviewField[] => [
    fld("payment.amount", "2500000"),
    fld("payment.time", "2026-11-20T20:05:00+07:00"),
    fld("payment.amount", "1000000"),
    fld("payment.time", "2026-11-20T20:20:00+07:00"),
    fld("suspect.account", "1234567890"),
    fld("suspect.account", "9876543210"),
    fld("suspect.name", "BUDI SANTOSO"),
    fld("suspect.name", "SITI AMINAH"),
    fld("suspect.bank", "BCA"),
    fld("victim.account", "0011223344"),
    fld("scam.narrative", "Saya ditipu."),
  ];

  it("makes one form per suspect account", () => {
    const r = renderPlaybook(indonesiaPlaybook, idFields(), idMeta);
    const iasc = r.forms.filter((f) => f.id.startsWith("iasc"));
    expect(iasc).toHaveLength(2);
    expect(iasc[0].steps).toHaveLength(5);
    const v = (i: number) => iasc[i].steps.flatMap((s) => s.fields.map((f) => f.value)).join("\n");
    expect(v(0)).toContain("1234567890");
    expect(v(0)).not.toContain("9876543210");
    expect(v(0)).toContain("Rp 2.500.000");
    expect(v(1)).toContain("9876543210");
    expect(v(1)).toContain("Rp 1.000.000");
    expect(v(0)).toContain("Tidak, saya mewakili korban");
  });

  it("shows bilingual labels, 1 MB limit and the police chronology letter", () => {
    const r = renderPlaybook(indonesiaPlaybook, idFields(), idMeta);
    const labels = r.forms[0].steps.flatMap((s) => s.fields.map((f) => f.label));
    expect(labels).toContain("Nama Bank (Bank name)");
    expect(r.uploadLimitBytes).toBe(1024 * 1024);
    const l = r.letters.find((x) => x.id === "kronologi")!;
    expect(l.title).toContain("Kronologi Kejadian");
    expect(l.text).toContain("1234567890");
    expect(l.text).toContain("9876543210");
    expect(l.text).toContain("{{verifyUrl}}");
    expect(l.text).toContain("{{sealedAtId}}");
  });

  it("still gives one form when no suspect account was found, marked missing", () => {
    const r = renderPlaybook(indonesiaPlaybook, idFields().filter((f) => f.key !== "suspect.account"), idMeta);
    const iasc = r.forms.filter((f) => f.id.startsWith("iasc"));
    expect(iasc).toHaveLength(1);
    expect(iasc[0].steps.flatMap((s) => s.fields).some((f) => f.missing)).toBe(true);
  });

  describe("pairs, holder names and repeated transfers", () => {
    const one = (): ReviewField[] => [
      fld("payment.amount", "1000000", { payIdx: 0 }),
      fld("payment.time", "2026-11-20T20:00:00+07:00", { payIdx: 0 }),
      fld("payment.amount", "500000", { payIdx: 1 }),
      fld("payment.time", "2026-11-20T20:10:00+07:00", { payIdx: 1 }),
      fld("payment.amount", "250000", { payIdx: 2 }),
      fld("payment.time", "2026-11-20T20:20:00+07:00", { payIdx: 2 }),
      fld("suspect.account", "1234567890", { payIdxs: [0, 1, 2] }),
      fld("suspect.name", "BUDI SANTOSO"),
      fld("victim.account", "0011223344"),
    ];
    const vals = (f: { steps: { fields: { value: string }[] }[] }) =>
      f.steps.flatMap((s) => s.fields.map((x) => x.value)).join("\n");
    const holder = (f: { steps: { fields: { label: string; value: string; missing: boolean; note?: string }[] }[] }) =>
      f.steps.flatMap((s) => s.fields).find((x) => x.label.startsWith("Nama Pemilik Rekening"))!;

    it("one account with three transfers lists every transfer and warns", () => {
      const r = renderPlaybook(indonesiaPlaybook, one(), idMeta);
      const iasc = r.forms.filter((f) => f.id.startsWith("iasc"));
      expect(iasc).toHaveLength(1);
      const tx = iasc[0].steps.filter((s) => s.title.includes("Data Transaksi"));
      expect(tx).toHaveLength(3);
      const all = vals(iasc[0]);
      expect(all).toContain("Rp 1.000.000");
      expect(all).toContain("Rp 500.000");
      expect(all).toContain("Rp 250.000");
      expect(iasc[0].notes?.join(" ")).toMatch(/3 payments/);
    });

    // a holder name is only a receipt's payee name, paired with the account that receipt paid (U4 item 2)
    const rec = (fileId: string) => ({ kind: "receipt" as const, fileId });
    it("never gives account 2 the holder name of account 1", () => {
      const fs = [
        fld("suspect.account", "1111111111", { source: rec("r1") }),
        fld("suspect.account", "2222222222", { source: rec("r2") }),
        fld("suspect.name", "BUDI SANTOSO", { source: rec("r1") }),
        fld("payment.amount", "100"),
      ];
      const r = renderPlaybook(indonesiaPlaybook, fs, idMeta).forms.filter((f) => f.id.startsWith("iasc"));
      expect(holder(r[0]).value).toBe("BUDI SANTOSO");
      expect(holder(r[1]).value).toBe("");
      expect(holder(r[1]).missing).toBe(true);
    });

    it("two accounts and one name from the same receipt: the name is assigned to neither, and flagged", () => {
      const src = rec("r1");
      const fs = [
        fld("suspect.account", "1111111111", { source: src }),
        fld("suspect.account", "2222222222", { source: src }),
        fld("suspect.name", "BUDI SANTOSO", { source: src }),
      ];
      const r = renderPlaybook(indonesiaPlaybook, fs, idMeta).forms.filter((f) => f.id.startsWith("iasc"));
      for (const f of r) {
        expect(holder(f).missing).toBe(true);
        expect(holder(f).value).toBe("");
        expect(holder(f).note).toContain("Check the name matches this account");
      }
    });

    it("blank names do not shift later names onto the wrong account", () => {
      const fs = [
        fld("suspect.account", "1111111111", { source: rec("r1") }),
        fld("suspect.account", "2222222222", { source: rec("r2") }),
        fld("suspect.name", "", { source: rec("r1") }),
        fld("suspect.name", "SITI AMINAH", { source: rec("r2") }),
      ];
      const r = renderPlaybook(indonesiaPlaybook, fs, idMeta).forms.filter((f) => f.id.startsWith("iasc"));
      expect(holder(r[0]).missing).toBe(true);
      expect(holder(r[1]).value).toBe("SITI AMINAH");
    });

    it("never pairs holder names by count or order, and never takes a name from the chat (U4 item 2)", () => {
      for (const src of [undefined, { kind: "chat" as const, messageId: "m1" }]) {
        const fs = [
          fld("suspect.account", "1111111111", src ? { source: src } : {}),
          fld("suspect.account", "2222222222"),
          fld("suspect.name", "BUDI SANTOSO", src ? { source: src } : {}),
          fld("suspect.name", "SITI AMINAH"),
        ];
        const r = renderPlaybook(indonesiaPlaybook, fs, idMeta);
        for (const f of r.forms.filter((x) => x.id.startsWith("iasc"))) expect(holder(f)).toMatchObject({ value: "", missing: true });
        expect(r.letters[0].text).not.toMatch(/Nama pemilik rekening tujuan|BUDI|SITI/);
      }
      // one account and one name the chat gave (a sender's display name): still not the holder
      const one = [fld("suspect.account", "1111111111"), fld("suspect.name", "CS Bank Nusantara", { source: { kind: "chat", messageId: "m2" } })];
      expect(holder(renderPlaybook(indonesiaPlaybook, one, idMeta).forms[0])).toMatchObject({ value: "", missing: true });
    });

    it("an unresolved mismatch is listed above the police chronology", () => {
      const fs = one().map((f) =>
        f.key === "payment.amount" && f.payIdx === 0
          ? { ...f, status: "mismatch" as const, confirmed: false, reason: "The receipt says Rp 1.000.000; the chat says Rp 900.000" }
          : f,
      );
      const l = renderPlaybook(indonesiaPlaybook, fs, idMeta).letters[0];
      expect(l.needs.join(" ")).toContain("The receipt says Rp 1.000.000; the chat says Rp 900.000");
      expect(l.text).not.toContain("The receipt says");
    });
  });
});

describe("India portal: the bank used for the payment", () => {
  it("is the victim's bank when known, and marked missing otherwise", async () => {
    const { renderPlaybook } = await import("./render");
    const { indiaPlaybook } = await import("./in");
    const meta = { country: "in" as const, role: "victim" as const, tz: "Asia/Kolkata", openedAt: "2026-11-20T17:00:00.000Z" };
    const row = (fs: Parameters<typeof renderPlaybook>[1]) =>
      renderPlaybook(indiaPlaybook, fs, meta).forms[0].steps[0].fields.find((f) => f.label === "Bank or wallet used for the payment")!;
    const bank = { id: "victim.bank", key: "victim.bank" as const, label: "Your bank", value: "Kotak Mahindra Bank", source: { kind: "user" as const }, status: "ok" as const, confirmed: true };
    expect(row([bank])).toMatchObject({ value: "Kotak Mahindra Bank", missing: false });
    expect(row([{ ...bank, value: "" }])).toMatchObject({ missing: true });
  });
});

describe("F3: documents never carry UI strings; instructions are Do-this rows", () => {
  const idMeta = {
    country: "id" as const,
    role: "victim" as const,
    tz: "Asia/Jakarta",
    openedAt: "2026-11-20T22:00:00+07:00",
    timeline: [{ at: "2026-11-20T21:30:00+07:00", actor: "victim", summary: "x" }],
    chatStart: "2026-11-20T21:14:00+07:00",
  };
  const two = (): ReviewField[] => [
    fld("payment.amount", "2500000", { payIdx: 0 }),
    fld("payment.time", "2026-11-20T21:41:35+07:00", { payIdx: 0 }),
    fld("payment.ref", "20261120214135881", { payIdx: 0 }),
    fld("payment.amount", "1500000", { payIdx: 1 }),
    fld("payment.time", "2026-11-20T21:56:04+07:00", { payIdx: 1 }),
    // as the review ties them: each account, its bank and its holder name point at the receipt that paid it
    fld("suspect.account", "7712 0100 9834 105", { payIdxs: [0], source: { kind: "receipt", fileId: "r1" } }),
    fld("suspect.account", "0231847562", { payIdxs: [1], source: { kind: "receipt", fileId: "r2" } }),
    fld("suspect.bank", "BRI", { source: { kind: "receipt", fileId: "r1" } }),
    fld("suspect.bank", "BCA", { source: { kind: "receipt", fileId: "r2" } }),
    fld("suspect.name", "PT Layanan Nasabah", { source: { kind: "receipt", fileId: "r1" } }),
    fld("suspect.name", "PT Verifikasi Aman", { source: { kind: "receipt", fileId: "r2" } }),
    // the scammer's WhatsApp display name: a name they used, never an account holder
    fld("suspect.name", "CS Bank Nusantara", { source: { kind: "chat", messageId: "m2" } }),
    fld("scam.type", "Fake bank customer service", { code: "fake_bank_cs" }),
    fld("scam.narrative", "I was told my card was blocked."),
    fld("scam.timeline", "20 Nov 2026, 9:14 PM: I asked about my card."),
  ];
  const all = (r: ReturnType<typeof renderPlaybook>) => r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields));

  it("IASC instructions are Do-this rows with no value to copy, in the right voice", () => {
    const r = renderPlaybook(indonesiaPlaybook, two(), idMeta);
    const dos = all(r).filter((f) => f.kind === "do");
    expect(dos.length).toBeGreaterThanOrEqual(4);
    const text = dos.map((f) => f.value).join("\n");
    expect(text).toContain("Upload a scan of your KTP (ID card), under 1 MB.");
    expect(text).not.toMatch(/the victim/i);
    const fam = all(renderPlaybook(indonesiaPlaybook, two(), { ...idMeta, role: "family" })).filter((f) => f.kind === "do");
    expect(fam.map((f) => f.value).join("\n")).toContain("Upload a scan of their KTP (ID card), under 1 MB.");
    // a copyable value is never an instruction
    for (const f of all(r).filter((x) => x.kind !== "do")) expect(f.value).not.toMatch(/^(?:Upload|Type|Not needed|Choose|Skip)/);
  });

  it("the second IASC form points to the first form's chronology and summary", () => {
    const [f1, f2] = renderPlaybook(indonesiaPlaybook, two(), idMeta).forms;
    const chron = (f: typeof f1) => f.steps.flatMap((s) => s.fields).find((x) => x.label.startsWith("Kronologi"))!;
    expect(chron(f1).sameAs).toBeUndefined();
    expect(chron(f2).sameAs).toBe("Form 1");
    expect(chron(f2).value).toBe(chron(f1).value);
  });

  it("the police chronology is written in Indonesian, with the facts filled in", () => {
    const l = renderPlaybook(indonesiaPlaybook, two(), idMeta).letters.find((x) => x.id === "kronologi")!;
    expect(l.text).toContain("KRONOLOGI KEJADIAN");
    expect(l.text).toContain(
      "Pada 20 November 2026 pukul 21.41 WIB, saya mentransfer Rp 2.500.000 ke rekening 7712 0100 9834 105 (BRI) atas nama PT Layanan Nasabah, nomor referensi 20261120214135881.",
    );
    expect(l.text).toContain("Pada 20 November 2026 pukul 21.56 WIB, saya mentransfer Rp 1.500.000 ke rekening 0231847562 (BCA) atas nama PT Verifikasi Aman.");
    expect(l.text).toContain("Total kerugian: Rp 4.000.000.");
    expect(l.text).toContain("Nama pemilik rekening tujuan: PT Layanan Nasabah, PT Verifikasi Aman\n");
    expect(l.text).toContain("Pelaku mengaku sebagai petugas layanan nasabah (customer service) bank.");
    expect(l.text).toContain("Percakapan dengan pelaku melalui WhatsApp dimulai pada 20 November 2026 pukul 21.14 WIB.");
    expect(l.text).not.toMatch(/\b(?:account|sealed|Evidence|Not found|transfer to|check)\b/);
    // the victim's account is unknown: a blank, and it is listed above the letter
    expect(l.text).toContain("Nomor rekening saya: ____________");
    expect(l.needs).toContain("your account number");
  });

  it("India: an unknown beneficiary bank leaves the line out, and the portal field is optional and empty", () => {
    const fs = inFields().filter((f) => f.key !== "suspect.bank");
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    expect(r.letters[0].text).not.toContain("Beneficiary bank");
    const bank = all(r).find((f) => f.label === "Suspect bank")!;
    expect(bank).toMatchObject({ missing: true, optional: true, value: "" });
  });

  it("no rendered text anywhere carries an em dash or a UI placeholder", () => {
    for (const r of [renderPlaybook(indiaPlaybook, inFields(), inMeta), renderPlaybook(indonesiaPlaybook, two(), idMeta)]) {
      const texts = [
        ...all(r).map((f) => f.value + (f.note ?? "")),
        ...r.letters.map((l) => l.text),
        ...(r.callCard?.lines.map((l) => l.text) ?? []),
        ...r.forms.flatMap((f) => [f.title, ...(f.notes ?? []), ...f.steps.map((s) => s.title)]),
      ];
      for (const t of texts) {
        expect(t).not.toContain("—");
        expect(t).not.toMatch(/Not found|check your receipt|please check/);
      }
    }
  });
});

describe("F3 round 1: seal lines in letters", () => {
  const text = ["Evidence: a tamper-evident copy of my evidence is verifiable at {{verifyUrl}}", "Evidence pack sealed at {{sealedAt}} (independent timestamp)", "", "Yours faithfully,"].join("\n");
  it("before sealing, the lines are left out (no placeholder text to copy or print)", async () => {
    const { fillSeal } = await import("./render");
    const out = fillSeal(text, undefined, "Asia/Kolkata");
    expect(out).toBe(["", "Yours faithfully,"].join("\n"));
    expect(out).not.toMatch(/\[|added when you seal|diisi/);
    const id = fillSeal("Bukti: {{verifyUrl}}\nBukti disegel pada {{sealedAtId}}.\nDemikian.", undefined, "Asia/Jakarta");
    expect(id).toBe("Demikian.");
  });
  it("after sealing, the real link and time (local first, then UTC and the authority)", async () => {
    const { fillSeal } = await import("./render");
    const out = fillSeal(text, { verifyUrl: "https://hourseal.vercel.app/verify/abc", tsaTime: "2026-11-29T15:41:16Z", tsa: "FreeTSA" }, "Asia/Kolkata");
    expect(out).toContain("verifiable at https://hourseal.vercel.app/verify/abc");
    expect(out).toContain("sealed at 29 Nov 2026, 9:11 PM (15:41 UTC, FreeTSA)");
  });
});

describe("F3 round 1: Indonesian dates and the first contact", () => {
  const idMeta = { country: "id" as const, role: "victim" as const, tz: "Asia/Jakarta", openedAt: "2026-11-30T05:00:00+07:00", chatStart: "2026-11-30T04:19:00+07:00" };
  const fs = (): ReviewField[] => [
    fld("payment.amount", "2500000"),
    fld("payment.time", "2026-11-30T04:51:00+07:00"),
    fld("suspect.account", "7712 0100 9834 105"),
    fld("victim.account", "0011223344"),
  ];
  it("IASC time fields are in the Indonesian format", () => {
    const r = renderPlaybook(indonesiaPlaybook, fs(), idMeta);
    const t = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Waktu Transfer"))!;
    expect(t.value).toBe("30 Nov 2026, 04.51 WIB");
  });
  it("the chronology's first contact is the chat's first message time, not the AI timeline", () => {
    const l = renderPlaybook(indonesiaPlaybook, fs(), { ...idMeta, timeline: [{ at: "2026-11-30T04:30:00+07:00", actor: "scammer", summary: "x" }] }).letters[0].text;
    expect(l).toContain("Percakapan dengan pelaku melalui WhatsApp dimulai pada 30 November 2026 pukul 04.19 WIB.");
    const none = renderPlaybook(indonesiaPlaybook, fs(), { ...idMeta, chatStart: undefined, timeline: [{ at: "2026-11-30T04:30:00+07:00", actor: "scammer", summary: "x" }] }).letters[0].text;
    expect(none).not.toContain("Percakapan dengan pelaku");
  });
});
