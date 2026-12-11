// U8 item 2 (mock-judge round 1): the India story said the money went "using account 50100482916375", an account the
// scammer only asked for in the chat; the receipt shows the payment went to the UPI ID secure.helpdesk.mh@okaxis. The
// story checker catches a payment-destination claim that names an identifier no confirmed receipt shows. It only
// flags: it never changes pairing or values (security gate 2, H-1).
import { describe, expect, it } from "vitest";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { applyReview } from "./model";
import { finish, india, indonesia } from "./testkit";
import { storyPaidToFlags, wrongPaidTo } from "./storyCheck";

// the India demo's tokens (request.ts tokenizes the demo chat and receipt to exactly these: see testkit's india())
const IN: TokenMap = new Map([
  ["[NAME-1]", { kind: "NAME", value: "Meera Iyer" }],
  ["[UPI-1]", { kind: "UPI", value: "rbi.safecustody@oksbi" }],
  ["[ACC-1]", { kind: "ACC", value: "50100482916375" }],
  ["[UPI-2]", { kind: "UPI", value: "mcc.verifydesk@ybl" }],
  ["[PH-1]", { kind: "PH", value: "+91 54019 27386" }],
  ["[UPI-3]", { kind: "UPI", value: "secure.helpdesk.mh@okaxis" }],
]);
const paidIn = { paid: ["secure.helpdesk.mh@okaxis"], map: IN };

describe("wrongPaidTo: payment-destination claims in a tokenized story", () => {
  it("India: a story that sends the money to the account the scammer asked for is flagged", () => {
    const story =
      "A man who said he was from the cyber police called me on WhatsApp video. He said my Aadhaar was linked to a case. I transferred ₹49,999 using account [ACC-1]. Later he asked for ₹2,40,000 more.";
    expect(wrongPaidTo(story, paidIn)).toEqual(["50100482916375"]);
  });

  it("India: the receipt's own payee is not flagged", () => {
    expect(wrongPaidTo("I transferred ₹49,999 to the UPI ID [UPI-3].", paidIn)).toEqual([]);
    // a clause that names the receipt's payee is never flagged for another identifier beside it
    expect(wrongPaidTo("I paid ₹49,999 to [UPI-3] instead of the account [ACC-1].", paidIn)).toEqual([]);
  });

  // the live Gemini story after the prompt rule (U8 live check 1, gemini-3.5-flash-lite), word for word
  it("the live India story after the prompt rule is not flagged", () => {
    const live =
      "He demanded that I transfer my savings to verify my accounts were not involved in money laundering. Believing his threats, I paid ₹49,999 to [UPI-3] with reference [REF-1]. Afterwards, he demanded a further transfer to [UPI-2], but after speaking with my son I realized it was a scam and refused, whereupon he threatened me with arrest.";
    expect(wrongPaidTo(live, paidIn)).toEqual([]);
  });

  it("what the scammer asked for or gave is not a destination", () => {
    for (const s of [
      "The caller asked me to transfer my savings to [UPI-1] or the account [ACC-1].",
      "He told me to send ₹2,40,000 to [UPI-2] and to call him on [PH-1].",
      "He gave me the account [ACC-1] and the UPI ID [UPI-1].",
      "I was asked to pay ₹2,40,000 more to [UPI-2].",
      "He sent me the account [ACC-1] for the RBI safe custody.",
    ])
      expect(wrongPaidTo(s, paidIn), s).toEqual([]);
  });

  it("another sentence's destination, or the next clause's request, is not this payment's", () => {
    const s = "I transferred ₹49,999 to [UPI-3], and then he asked me to transfer ₹2,40,000 to [UPI-2]. He gave me [ACC-1].";
    expect(wrongPaidTo(s, paidIn)).toEqual([]);
  });

  it("the victim's own account is not a destination", () => {
    const own = new Map(IN).set("[ACC-9]", { kind: "ACC", value: "XXXX4821" });
    expect(wrongPaidTo("I transferred ₹49,999 from my account [ACC-9].", { ...paidIn, map: own, own: ["XXXX4821"] })).toEqual([]);
    expect(wrongPaidTo("I transferred ₹49,999 from [ACC-9] to the RBI account.", { ...paidIn, map: own })).toEqual([]);
  });

  it("sent needs money in its clause: sending a phone number is not a payment", () => {
    expect(wrongPaidTo("I sent my number [PH-1] to him.", paidIn)).toEqual([]);
    expect(wrongPaidTo("I sent ₹49,999 to [PH-1].", paidIn)).toEqual(["+91 54019 27386"]);
    // a time or a date is not money (U8 fix round 1, Important 1)
    expect(wrongPaidTo("I sent a message to [PH-1] at 10:30 PM.", paidIn)).toEqual([]);
    expect(wrongPaidTo("I sent my details to [PH-1] on 20 November.", paidIn)).toEqual([]);
    expect(wrongPaidTo("Saya mengirim pesan ke [PH-1] pada 20 November.", paidIn)).toEqual([]);
    // an amount as the app writes it is money
    expect(wrongPaidTo("I sent 49,999 to [PH-1].", paidIn)).toEqual(["+91 54019 27386"]);
    expect(wrongPaidTo("Saya mengirim Rp 2.500.000 ke [PH-1].", paidIn)).toEqual(["+91 54019 27386"]);
    // a token's counter is not money
    const ph12 = new Map(IN).set("[PH-12]", { kind: "PH", value: "+91 98765 43210" });
    expect(wrongPaidTo("I sent my number [PH-12] to him.", { ...paidIn, map: ph12 })).toEqual([]);
  });

  // U8 fix round 1, Minor 3: a partly masked receipt account is compared only on the digits it shows
  it("a masked receipt account matches the full account in the story by its visible digits", () => {
    expect(wrongPaidTo("I transferred ₹49,999 to account [ACC-1].", { paid: ["50100XXXXX6375"], map: IN })).toEqual([]);
    expect(wrongPaidTo("I transferred ₹49,999 to account [ACC-1].", { paid: ["XXXXXXXXXX6375"], map: IN })).toEqual([]);
    // visible digits that disagree: a different account
    expect(wrongPaidTo("I transferred ₹49,999 to account [ACC-1].", { paid: ["77700XXXXX1234"], map: IN })).toEqual(["50100482916375"]);
  });

  it("Indonesian: a transfer to an account the receipt does not show is flagged", () => {
    const map: TokenMap = new Map([
      ["[ACC-1]", { kind: "ACC", value: "7712 0100 9834 105" }],
      ["[ACC-2]", { kind: "ACC", value: "0231847562" }],
    ]);
    expect(wrongPaidTo("Saya mentransfer Rp 2.500.000 ke rekening [ACC-2].", { paid: ["7712 0100 9834 105"], map })).toEqual(["0231847562"]);
    // the same account written another way (spaces) is the same account
    expect(wrongPaidTo("Saya mentransfer Rp 2.500.000 ke rekening [ACC-1].", { paid: ["771201009834105"], map })).toEqual([]);
    // "the scammer asked me to transfer": saya is the object here
    expect(wrongPaidTo("Pelaku meminta saya mentransfer Rp 2.500.000 ke rekening [ACC-2].", { paid: ["7712 0100 9834 105"], map })).toEqual([]);
    expect(wrongPaidTo("Saya diminta mentransfer Rp 2.500.000 ke rekening [ACC-2].", { paid: ["7712 0100 9834 105"], map })).toEqual([]);
    expect(wrongPaidTo("Kemudian saya melakukan transfer ke rekening BCA [ACC-2].", { paid: ["7712 0100 9834 105"], map })).toEqual(["0231847562"]);
  });
});

describe("storyPaidToFlags: the report's story and chronology against the confirmed receipts", () => {
  it("India: the AI's story naming the chat's account is flagged with the receipt's payee", () => {
    const base = india("gemini");
    const inputs = { ...base, x: { ...base.x, narrative: "I was threatened with arrest. I transferred ₹49,999 using account [ACC-1]." } };
    const s = finish(inputs);
    const fields = applyReview(inputs, s).fields;
    expect(storyPaidToFlags(inputs, s, fields)).toEqual([{ key: "scam.narrative", said: "50100482916375", paid: ["secure.helpdesk.mh@okaxis"] }]);
  });

  it("India: the AI's story naming the receipt's payee is not flagged", () => {
    const base = india("gemini");
    const inputs = { ...base, x: { ...base.x, narrative: "I was threatened with arrest. I transferred ₹49,999 to [UPI-3]." } };
    const s = finish(inputs);
    expect(storyPaidToFlags(inputs, s, applyReview(inputs, s).fields)).toEqual([]);
  });

  it("an AI chronology line is checked too; a line the rules quote from the chat never is", () => {
    const base = india("gemini");
    const line = { at: "2026-11-20T22:05+05:30", actor: "victim" as const, summary: "I transferred ₹49,999 to [UPI-1].", sourceIds: ["m13"] };
    const inputs = { ...base, x: { ...base.x, narrative: "", timeline: [line] } };
    const s = finish(inputs);
    expect(storyPaidToFlags(inputs, s, applyReview(inputs, s).fields)).toEqual([{ key: "scam.timeline", said: "rbi.safecustody@oksbi", paid: ["secure.helpdesk.mh@okaxis"] }]);
    const quoted = { ...inputs, x: { ...inputs.x, timeline: [{ ...line, quoted: true as const }] } };
    expect(storyPaidToFlags(quoted, s, applyReview(quoted, s).fields)).toEqual([]);
  });

  // U8 fix round 1, Minor 1: a receipt with both a payee UPI ID and a payee account: either one is where the money went
  it("a story naming the receipt's account (beside its UPI payee) is not flagged", () => {
    const base = india("gemini", { account: "50100482916375" });
    const inputs = { ...base, x: { ...base.x, narrative: "I was threatened with arrest. I transferred ₹49,999 to account [ACC-1]." } };
    const s = finish(inputs);
    expect(storyPaidToFlags(inputs, s, applyReview(inputs, s).fields)).toEqual([]);
  });

  it("the rules fallback is never flagged (its story is the user's own words, its chronology quotes the chat)", () => {
    for (const inputs of [india("rules"), indonesia("rules")]) {
      const s = finish(inputs);
      expect(storyPaidToFlags(inputs, s, applyReview(inputs, s).fields)).toEqual([]);
    }
  });

  it("Indonesia: each transfer to the account its own receipt shows is not flagged; another account is", () => {
    const base = indonesia("gemini");
    const ok = "Saya mentransfer Rp 2.500.000 ke rekening BRI [ACC-1]. Kemudian saya mentransfer Rp 1.500.000 ke rekening BCA [ACC-2].";
    const inputs = { ...base, x: { ...base.x, narrative: ok } };
    const s = finish(inputs);
    expect(storyPaidToFlags(inputs, s, applyReview(inputs, s).fields)).toEqual([]);
    const map = new Map(base.map).set("[ACC-3]", { kind: "ACC", value: "5550001112" });
    const wrong = { ...inputs, map, x: { ...inputs.x, narrative: `${ok} Lalu saya mentransfer Rp 1.000.000 ke rekening [ACC-3].` } };
    const flags = storyPaidToFlags(wrong, s, applyReview(wrong, s).fields);
    expect(flags.map((f) => [f.key, f.said])).toEqual([["scam.narrative", "5550001112"]]);
    expect(flags[0].paid).toHaveLength(2);
  });
});
