// India playbook. Sources (research, Task 7 brief):
//  - 1930 is the national cyber-fraud helpline. After calling 1930, register the complaint on
//    https://cybercrime.gov.in within 24 hours using the acknowledgement number (government-hosted
//    instruction sheet, nicdc.in).
//  - Send a written complaint to the bank within 3 working days of the unauthorised transaction.
//  - Portal fields per published guides: bank/wallet name, debited account or UPI ID, transaction ID / UTR,
//    amount, date and time, suspect account/UPI/phone, what kind of fraud, description. The portal sends a one-time
//    code to an Indian phone, so the field names were taken from the guides: the section says they may differ slightly.
//  - Upload limit: 5 MB (the stricter of the conflicting guides).
import { t } from "@/i18n";
import type { Playbook } from "./types";

const ACCOUNT_LINE = "My bank account is {victim.account}.";
const LETTER_ACCOUNT_LINE = "I am writing to report a cyber fraud on my account {victim.account}.";

export const indiaPlaybook: Playbook = {
  id: "in",
  channelName: "The 1930 helpline and cybercrime.gov.in, India",
  callCard: {
    number: "1930",
    // Each line short, plain and speakable.
    lines: [
      "{payments.cheated}",
      "The transaction ID / UTR is {payment.ref}.",
      "I paid to {suspect.payee}.",
      "My bank is {victim.bank|blank}.",
      ACCOUNT_LINE,
      "Please give me the acknowledgement number.",
    ],
  },
  forms: [
    {
      id: "portal",
      title: "National Cyber Crime Reporting Portal (cybercrime.gov.in)",
      notes: [
        "The field names on cybercrime.gov.in may differ slightly from ours. The portal will text a code to your phone; have it nearby.",
        "Register within 24 hours of your 1930 call, and enter the acknowledgement number the 1930 operator gave you.",
      ],
      steps: [
        {
          title: "Transaction details",
          perPayment: true,
          fields: [
            { label: "Bank or wallet used for the payment", from: "victim.bank", help: "Copy it from your payment app or receipt." },
            { label: "Debited account number or UPI ID", from: "victim.account" },
            { label: "Transaction ID / UTR", from: "payment.ref" },
            { label: "Amount lost", from: "payment.amount" },
            { label: "Date and time of transaction", from: "payment.time" },
            { label: "Paid to (account number / UPI ID)", from: "{suspect.payee|raw}" },
          ],
        },
        {
          title: "Suspect details",
          fields: [
            { label: "Suspect UPI ID", from: "suspect.upi", expand: true, optional: true },
            { label: "Suspect account number", from: "suspect.account", expand: true, optional: true },
            { label: "Suspect bank", from: "suspect.bank", optional: true },
            { label: "Suspect phone number", from: "suspect.phone", optional: true },
            // every name or organisation the user marked as the scammer's, one row each (U10 item 1)
            { label: "Name the suspect used", from: "suspect.name", expand: true, optional: true },
          ],
        },
        {
          title: "What happened",
          fields: [
            { label: "Type of fraud", from: "scam.type", help: "Pick the closest option on the portal." },
            { label: "Description", from: "scam.narrative" },
          ],
        },
      ],
    },
  ],
  letters: [
    {
      id: "bank-letter",
      title: "Complaint letter to your bank (send within 3 working days)",
      body: [
        "Date: {meta.today}",
        "",
        "To,",
        "{meta.branch}",
        "",
        "Subject: Complaint about {payments.subject}. Request to block the beneficiary and hold the funds",
        "",
        "Sir / Madam,",
        "",
        LETTER_ACCOUNT_LINE,
        "",
        "I was cheated of {payments.total} in total. The payments were:",
        "{payments.list}",
        "Beneficiary bank: {suspect.bank*|omit}.",
        "",
        "What happened:",
        "{scam.narrative}",
        "",
        "Sequence of events:",
        "{meta.timeline}",
        "",
        "I have reported this to the National Cyber Crime Helpline 1930 and will register the complaint on cybercrime.gov.in. Acknowledgement number: ______________",
        "",
        "I request you to: (1) block or freeze the beneficiary account, (2) hold the disputed amount, (3) start the dispute and reversal process, and (4) give me a written acknowledgement of this complaint.",
        "",
        "Evidence: a tamper-evident copy of my evidence is verifiable at {{verifyUrl}}",
        "Evidence pack sealed at {{sealedAt}} (independent timestamp)",
        "",
        "Yours faithfully,",
        "______________",
      ].join("\n"),
      fillIns: ["the acknowledgement number from your 1930 call", "your name and signature"],
    },
  ],
  deadlines: [
    {
      id: "portal-24h",
      label: "Register on cybercrime.gov.in with the acknowledgement number, within 24 hours of your 1930 call",
      labelFallback: "Register on cybercrime.gov.in within 24 hours of your 1930 call",
      rule: { hours: 24 },
      from: "calledAt",
    },
    // Working days skip Saturday and Sunday only; public holidays are not modelled, so the date shown is never later
    // than the real one.
    { id: "bank-3wd", label: "Send the complaint letter to your bank within 3 working days (weekends and public holidays don't count)", rule: { workingDays: 3 }, from: "scamAt" },
  ],
  uploadLimitBytes: 5 * 1024 * 1024,
  verifyNote: "Nothing is filed for you. Call 1930 yourself, then enter these details on the portal and send the letter to your bank.",
  // the receipt shows the account only masked: say the digits it ends in, never "XXXX4821" (U5 fix round 1)
  maskedAccountLines: {
    [ACCOUNT_LINE]: t.report.maskedAccount.callLine,
    [LETTER_ACCOUNT_LINE]: t.report.maskedAccount.bankLetter,
  },
};
