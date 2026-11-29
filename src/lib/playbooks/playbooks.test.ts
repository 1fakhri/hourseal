import { describe, expect, it } from "vitest";
import type { ReviewField, FieldKey } from "@/lib/review/buildFields";
import { renderPlaybook, NOT_FOUND } from "./render";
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
  fld("scam.type", "Digital arrest", { code: "digital_arrest" }),
  fld("scam.narrative", "A caller said I was under digital arrest and told me to pay."),
];

describe("India playbook", () => {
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
    expect(text).toContain("XXXX1234");
    expect(text).not.toContain(NOT_FOUND);
  });

  it("has portal fields, a bank letter with placeholders, and deadlines", () => {
    const r = renderPlaybook(indiaPlaybook, inFields(), inMeta);
    const portal = r.forms[0];
    expect(portal.notes?.join(" ")).toContain("Check the field names on cybercrime.gov.in");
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

  it("unfilled values show the not-found text and the line is marked", () => {
    const fs = inFields().filter((f) => f.key !== "payment.ref" && f.key !== "suspect.upi" && f.key !== "suspect.account");
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    const utr = r.callCard!.lines.find((l) => l.text.includes("transaction ID"))!;
    expect(utr.missing).toBe(true);
    expect(utr.text).toContain("Not found — check your receipt");
    const payee = r.callCard!.lines.find((l) => l.text.startsWith("I paid to"))!;
    expect(payee.missing).toBe(true);
    expect(NOT_FOUND).toBe("Not found — check your receipt");
    const refField = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.includes("UTR"))!;
    expect(refField.missing).toBe(true);
    expect(refField.value).toBe(NOT_FOUND);
    expect(r.letters[0].missing).toBe(true);
  });

  it("lists every suspect UPI on the call card", () => {
    const fs = [...inFields(), fld("suspect.upi", "second@ybl")];
    const r = renderPlaybook(indiaPlaybook, fs, inMeta);
    const payee = r.callCard!.lines.find((l) => l.text.startsWith("I paid to"))!.text;
    expect(payee).toContain("rbi.safecustody@oksbi");
    expect(payee).toContain("second@ybl");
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
    expect(l.text).toContain("{{sealedAt}}");
  });

  it("still gives one form when no suspect account was found, marked missing", () => {
    const r = renderPlaybook(indonesiaPlaybook, idFields().filter((f) => f.key !== "suspect.account"), idMeta);
    const iasc = r.forms.filter((f) => f.id.startsWith("iasc"));
    expect(iasc).toHaveLength(1);
    expect(iasc[0].steps.flatMap((s) => s.fields).some((f) => f.missing)).toBe(true);
  });
});
