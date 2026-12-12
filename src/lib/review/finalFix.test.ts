// Final-review fix wave: each case runs the device pipeline end to end (testkit), like the U4/U5 tests.
import { describe, expect, it } from "vitest";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { digitsOf } from "@/lib/privacy/detect";
import { formatMoney } from "@/lib/checks/crossChecks";
import { applyReview, emptyReviewState, overrideFor, type ReviewInputs, type ReviewState } from "./model";
import { buildBeats, chooseMismatch, clearMismatch, gapLine, typeMismatch } from "./beats";
import { finish, india, indonesia, indonesiaModel, chatFx, report } from "./testkit";
import { storyPaidToFlags } from "./storyCheck";

const DEMO_PAYEE = "secure.helpdesk.mh@okaxis";
const CHAT_UPI = "rbi.safecustody@oksbi";
const PHONE_UPI = "9876543210@ybl"; // the most common UPI ID shape in India: a mobile number at a bank handle

/** The India demo's chat with the scammer's mobile number typed first, as "98765 43210" (a PH token minted before the
 *  receipt's UPI ID, which has the same digits). */
const withPhone = (chat: string) =>
  chat.replace("A parcel booked in your name", "Call me on 98765 43210 if the call drops. A parcel booked in your name");
/** The scammer sent a QR code: the chat never names a UPI ID or an account. */
const qrOnly = (chat: string) =>
  chat.replace("UPI ID: rbi.safecustody@oksbi\nAccount: 50100482916375, IFSC HDFC0001234, name: RBI Verification Dept", "Scan the QR code I am sending to pay.");

function paidTo(r: RenderedPlaybook) {
  const fields = r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields));
  return {
    call: r.callCard!.lines.map((l) => l.text).filter((l) => /\bI paid to\b/.test(l)),
    portal: fields.filter((f) => f.label.startsWith("Paid to")).map((f) => f.value),
    upi: fields.filter((f) => /UPI ID/.test(f.label) && /suspect|scammer/i.test(f.label)).map((f) => f.value),
    letter: r.letters.find((l) => l.id === "bank-letter")!.text.split("\n").filter((l) => /paid to/i.test(l)),
  };
}

describe("Important 1: 'Paid to' keeps a phone-number UPI ID from the receipt", () => {
  const chat = withPhone(chatFx("android-in.txt"));

  it("the chat also offers another UPI ID: the 1930 line and the portal name only the receipt's UPI ID", () => {
    const inputs = india("rules", { payee: PHONE_UPI }, chat);
    // the setup: a PH token with the same digits is minted before the receipt's UPI token
    const ph = [...inputs.map].find(([, e]) => e.kind === "PH" && digitsOf(e.value) === "9876543210");
    const upi = [...inputs.map].find(([, e]) => e.kind === "UPI" && e.value === PHONE_UPI);
    expect(ph && upi).toBeTruthy();
    expect([...inputs.map.keys()].indexOf(ph![0])).toBeLessThan([...inputs.map.keys()].indexOf(upi![0]));

    const r = paidTo(report(inputs));
    expect(r.call).toEqual([`I paid to UPI ID ${PHONE_UPI}.`]);
    expect(r.portal.length).toBeGreaterThan(0);
    for (const v of r.portal) expect(v).toBe(PHONE_UPI);
    for (const l of r.letter) {
      expect(l).toContain(`paid to UPI ID ${PHONE_UPI}`);
      expect(l).not.toContain(CHAT_UPI);
    }
  });

  it("QR code (the chat never names the UPI ID): the receipt's payee still reaches 'Paid to'", () => {
    const inputs = india("rules", { payee: PHONE_UPI }, qrOnly(chat));
    // the chat never names the receipt's UPI ID (only the scammer's phone number, with the same digits)
    expect(inputs.opts.messages!.some((m) => m.text.includes(PHONE_UPI) || m.text.includes(CHAT_UPI))).toBe(false);
    const r = paidTo(report(inputs));
    expect(r.call).toEqual([`I paid to UPI ID ${PHONE_UPI}.`]);
    expect(r.portal.length).toBeGreaterThan(0);
    for (const v of r.portal) expect(v).toBe(PHONE_UPI);
    const view = applyReview(inputs, finish(inputs));
    expect(view.fields.filter((f) => f.key === "suspect.upi").map((f) => f.value)).toContain(PHONE_UPI);
  });

  it("control: the demo is unchanged (its payee has no digits)", () => {
    const r = paidTo(report(india("rules")));
    expect(r.call).toEqual([`I paid to UPI ID ${DEMO_PAYEE}.`]);
    for (const v of r.portal) expect(v).toBe(DEMO_PAYEE);
  });
});

describe("Minor 8: a payee that is a phone number is shown on India's 'Paid to'", () => {
  it("UPI to a mobile number (the receipt shows only the number): the 1930 line, the portal and the letter name it", () => {
    const inputs = india("rules", { payee: "9876543210" }, qrOnly(withPhone(chatFx("android-in.txt"))));
    const r = paidTo(report(inputs));
    expect(r.call).toEqual(["I paid to phone number 98765 43210."]);
    expect(r.portal.length).toBeGreaterThan(0);
    for (const v of r.portal) expect(v).toBe("98765 43210");
    expect(r.letter.length).toBeGreaterThan(0);
    for (const l of r.letter) expect(l).toContain("paid to phone number 98765 43210");
  });

  it("a phone number no payment went to (a call-back number) is never offered as the payee", () => {
    // the demo's chat has "Call back on +91 54019 27386": not where the money went
    const r = paidTo(report(india("rules")));
    for (const l of [...r.call, ...r.portal, ...r.letter]) expect(l).not.toMatch(/54019|phone number/);
  });
});

describe("M15: 'Your report says so' is true: the letter states what the receipt shows", () => {
  const amountGap = (inputs: ReviewInputs, s: ReviewState) => buildBeats(inputs, s).mismatches.find((m) => m.kind === "amount")!;
  const letterOf = (inputs: ReviewInputs, s: ReviewState, id: string) => report(inputs, s).letters.find((l) => l.id === id)!.text;
  const RECEIPT_AMOUNT = formatMoney("49999.00", "in"); // the India demo receipt's ₹49,999 (the spec's planted mismatch)

  it("India: the chat's ₹50,000 is used; the bank letter says the receipt shows ₹49,999, in one plain sentence", () => {
    const inputs = india("rules");
    const s = chooseMismatch(emptyReviewState(), amountGap(inputs, emptyReviewState()), "chat");
    expect(gapLine(amountGap(inputs, s), "in", "Asia/Kolkata")).toMatch(/Your report says so\.$/);
    const letter = letterOf(inputs, s, "bank-letter");
    expect(letter).toContain(`My receipt for this payment shows the amount ${RECEIPT_AMOUNT}.`);
    expect(letter).toContain(formatMoney("50000", "in"));
  });

  /** "Neither is right" on the India demo: the user corrects the receipt's amount to ₹45,000 (the OCR read ₹49,999) */
  const corrected = (inputs: ReviewInputs) => {
    const m = amountGap(inputs, emptyReviewState());
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    return { m, s: typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m) };
  };

  it("India: a value typed over the receipt's side is the receipt's now (the user's correction wins): no gap, no sentence", () => {
    const inputs = india("rules");
    const { s } = corrected(inputs);
    expect(amountGap(inputs, s).differs).toBeUndefined();
    const letter = letterOf(inputs, s, "bank-letter");
    expect(letter).not.toContain("My receipt for this payment shows");
    expect(letter).not.toContain(RECEIPT_AMOUNT); // the OCR reading the user replaced is in no letter
  });

  it("India: the chat side chosen after a receipt correction: the letter and the Check line state the corrected value, never the OCR one", () => {
    const inputs = india("rules");
    const { m, s: typed } = corrected(inputs);
    const s = chooseMismatch(clearMismatch(typed, m), m, "chat");
    const gap = amountGap(inputs, s);
    expect(gap).toMatchObject({ chosen: "chat", typed: "receipt" });
    expect(Number(gap.differs)).toBe(45000);
    expect(gapLine(gap, "in", "Asia/Kolkata")).toBe(
      `The amount differs from your receipt. You used ${formatMoney("50000", "in")} and your receipt says ${formatMoney("45000", "in")}. Your report says so.`,
    );
    const letter = letterOf(inputs, s, "bank-letter");
    expect(letter).toContain(`My receipt for this payment shows the amount ${formatMoney("45000", "in")}.`);
    expect(letter).not.toContain(RECEIPT_AMOUNT);
  });

  it("control: the receipt's own amount is used: no gap line, no sentence", () => {
    const inputs = india("rules");
    const s = chooseMismatch(emptyReviewState(), amountGap(inputs, emptyReviewState()), "receipt");
    expect(amountGap(inputs, s).differs).toBeUndefined();
    expect(letterOf(inputs, s, "bank-letter")).not.toContain("My receipt for this payment shows");
  });

  it("Indonesia: the chronology for the police says it in Indonesian", () => {
    // the victim's chat says Rp 1.600.000 for the second transfer; its receipt shows Rp 1.500.000
    const chat = chatFx("android-id.txt").replace("Sudah saya transfer lagi Rp 1.500.000", "Sudah saya transfer lagi Rp 1.600.000");
    const inputs = indonesia("rules", chat);
    const m = amountGap(inputs, emptyReviewState());
    expect(m).toBeTruthy();
    const s = chooseMismatch(emptyReviewState(), m, "chat");
    expect(amountGap(inputs, s).differs).toBeTruthy();
    const text = letterOf(inputs, s, "kronologi");
    expect(text).toContain(`Bukti transfer saya untuk transfer ini menunjukkan jumlah ${formatMoney("1500000", "id")}.`);
    expect(text).not.toContain("My receipt");
  });
});

describe("Minor 3: the story check reads only what goes in the report (after the Indonesian language gate)", () => {
  const ID_STORY = "Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara. Kemudian saya mentransfer Rp 2.500.000 ke rekening {ACC}.";
  /** the Indonesia sample as a model result whose chronology's second line sends the money to the victim's own phone
   *  number token (the chat quotes it: "Hubungi saya di 0812-3456-7890") */
  const withLine = (line: string) => {
    const base = indonesiaModel(ID_STORY, ["Pelaku meminta kode OTP.", line]);
    const ph = [...base.map].find(([, e]) => e.kind === "PH" && digitsOf(e.value) === "081234567890")![0];
    return { ...base, x: { ...base.x, timeline: base.x.timeline.map((e) => ({ ...e, summary: e.summary.replace("{PH}", ph) })) } };
  };

  it("an English chronology the gate replaced with the rules' raises no flag, though the shown one quotes that number", () => {
    const inputs = withLine("I transferred Rp 2.500.000 to {PH}.");
    const s = finish(inputs);
    const view = applyReview(inputs, s);
    const shown = view.fields.find((f) => f.key === "scam.timeline")!.value;
    expect(shown).not.toContain("I transferred"); // the gate replaced it
    expect(shown).toContain("0812-3456-7890"); // the rules chronology quotes the number
    expect(storyPaidToFlags(inputs, s, view.fields)).toEqual([]);
  });

  it("control: the same line in Indonesian is kept, so it is checked and flagged", () => {
    const inputs = withLine("Saya mentransfer Rp 2.500.000 ke {PH}.");
    const s = finish(inputs);
    const view = applyReview(inputs, s);
    expect(view.fields.find((f) => f.key === "scam.timeline")!.value).toContain("Saya mentransfer Rp 2.500.000 ke 0812-3456-7890");
    expect(storyPaidToFlags(inputs, s, view.fields).map((f) => [f.key, f.said])).toEqual([["scam.timeline", "0812-3456-7890"]]);
  });
});
