import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { RenderedField } from "@/lib/playbooks/types";
import { FormSteps, Letter, isIdentifier, titleParts } from "./FormSteps";

const form = (f: RenderedField) => ({ id: "portal", title: "Portal", steps: [{ title: "Suspect details", fields: [f] }] });

describe("FormSteps", () => {
  // T6 fix round 1: a partly filled template can be missing and carry a note (render.ts); the note always shows
  it("a missing value that carries a note shows the note too, with nothing to copy", () => {
    const { container } = render(
      <FormSteps form={form({ label: "Suspect bank", value: "", missing: true, note: "Check the bank matches this account." })} />,
    );
    const row = container.querySelector("dl.summary > div")!;
    expect(row.querySelector("dd")).toHaveTextContent("Check the bank matches this account.");
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
  });
  it("an optional value that is not there keeps its help and its note", () => {
    const { container } = render(
      <FormSteps
        form={form({ label: "Suspect bank", value: "", missing: true, optional: true, help: "On the scammer's account details.", note: "Check which payee this payment went to." })}
      />,
    );
    const dd = container.querySelector("dl.summary > div dd")!;
    expect(dd).toHaveClass("pending");
    expect(dd).toHaveTextContent("On the scammer's account details.");
    expect(dd).toHaveTextContent("Check which payee this payment went to.");
  });
  it("each answer is a summary row: label, the value (an identifier in mono), and Copy naming the label", () => {
    const { container } = render(<FormSteps form={form({ label: "Transaction ID / UTR", value: "418297365012", missing: false })} />);
    const row = container.querySelector("dl.summary > div")!;
    expect(row.querySelector("dt")).toHaveTextContent("Transaction ID / UTR");
    expect(row.querySelector("dd .mono")).toHaveTextContent("418297365012");
    const copy = screen.getByRole("button", { name: "Copy Transaction ID / UTR" });
    expect(copy.closest("dd")).toHaveClass("act");
    expect(row.contains(copy)).toBe(true);
  });

  it("marks a missing required value and says what to do, with nothing to copy", () => {
    render(<FormSteps form={form({ label: "Transaction ID / UTR", value: "", missing: true })} />);
    const row = screen.getByText("Transaction ID / UTR").closest("[data-row]")!;
    expect(row).toHaveAttribute("data-missing", "required");
    expect(screen.getByText("We didn't find this. Look for it on your receipt or in your banking app.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("an optional value that is not there says to leave it blank (a UPI-only case has no suspect bank)", () => {
    render(<FormSteps form={form({ label: "Suspect bank", value: "", missing: true, optional: true })} />);
    // the label says it is optional (R3)
    const row = screen.getByText("Suspect bank (optional)").closest("[data-row]")!;
    expect(row).toHaveAttribute("data-missing", "optional");
    expect(screen.getByText("Leave blank if you don't know.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("a masked account number is still needed: the receipt's last digits as a hint, nothing to copy (U5 item 3)", () => {
    render(<FormSteps form={form({ label: "Nomor Rekening (Account number)", value: "", missing: true, masked: { last: "7764", role: "victim" } })} />);
    const row = screen.getByText("Nomor Rekening (Account number)").closest("[data-row]")!;
    expect(row).toHaveAttribute("data-missing", "required");
    expect(row).toHaveTextContent("Your receipt shows only the last digits (…7764). Type your full account number.");
    expect(row).not.toHaveTextContent("XXXX");
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("for a family member's case the hint speaks of their account", () => {
    render(<FormSteps form={form({ label: "Debited account number or UPI ID", value: "", missing: true, masked: { last: "4821", role: "family" } })} />);
    expect(screen.getByText("Debited account number or UPI ID").closest("[data-row]")!).toHaveTextContent("The receipt shows only the last digits (…4821). Type their full account number.");
  });

  it("an instruction is a Do-this row with no Copy button", () => {
    render(<FormSteps form={form({ label: "Scan KTP / identitas (ID scan)", value: "Upload a scan of your KTP (ID card), under 1 MB.", missing: false, kind: "do" })} />);
    const row = screen.getByText("Scan KTP / identitas (ID scan)").closest("[data-row]")!;
    expect(row).toHaveAttribute("data-kind", "do");
    // no visible "Do this:" label (taste-7 ruling 4); the words stay for assistive tech
    expect(row).toHaveTextContent("Do this. Upload a scan");
    expect(screen.getByText("Upload a scan of your KTP (ID card), under 1 MB.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("a shared text in a later form points back to Form 1 and still copies", () => {
    render(<FormSteps form={form({ label: "Kronologi Kejadian", value: "20 Nov 2026, 9:14 PM: I asked about my card.", missing: false, sameAs: "Form 1" })} />);
    expect(screen.getByText("Same as in Form 1.")).toBeInTheDocument();
    expect(screen.queryByText("20 Nov 2026, 9:14 PM: I asked about my card.")).toBeNull();
    expect(screen.getByRole("button", { name: "Copy Kronologi Kejadian" })).toBeInTheDocument();
  });
});

describe("Letter", () => {
  it("lists what needs the user above the letter and offers a PDF", () => {
    render(<Letter id="bank-letter" title="Complaint letter" text={"Acknowledgement number: ______________"} note="" needs={["your account number", "your name and signature"]} file="bank-letter" lang="en" />);
    expect(screen.getByText("Needs you before you send it")).toBeInTheDocument();
    expect(screen.getByText("your account number")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download the PDF, Complaint letter" })).toBeInTheDocument();
  });
});

describe("titleParts (taste-10 ruling 7: no parenthesised text in a heading)", () => {
  it("moves the parenthesised part to its own line, capitalised, and keeps a domain as written", () => {
    expect(titleParts("Data Korban (Victim)")).toEqual({ main: "Data Korban", aside: "Victim" });
    expect(titleParts("Complaint letter to your bank (send within 3 working days)")).toEqual({ main: "Complaint letter to your bank", aside: "Send within 3 working days" });
    expect(titleParts("National Cyber Crime Reporting Portal (cybercrime.gov.in)")).toEqual({ main: "National Cyber Crime Reporting Portal", aside: "cybercrime.gov.in" });
    expect(titleParts("Suspect details")).toEqual({ main: "Suspect details" });
  });
  it("a step title is split on screen: the heading has no brackets, the English after the name (v3 .formsteps)", () => {
    const { container } = render(<FormSteps form={{ id: "iasc", title: "IASC", steps: [{ title: "Data Korban (Victim)", fields: [] }] }} />);
    const h = screen.getByRole("heading", { level: 3 });
    expect(h).toHaveTextContent(/^Data Korban Victim$/);
    expect(h).not.toHaveTextContent(/[()]/);
    expect(h.querySelector("span")).toHaveTextContent("Victim");
    expect(container.querySelector("ol.formsteps .fs-h .k")).toHaveTextContent("Step 1");
  });
  it("the India portal's steps are plain sections (report-in.html): no Step label", () => {
    const { container } = render(<FormSteps numbered={false} form={{ id: "portal", title: "Portal", steps: [{ title: "Transaction details", fields: [] }] }} />);
    expect(screen.getByRole("heading", { level: 3, name: "Transaction details" })).toBeInTheDocument();
    expect(container.querySelector(".formsteps, .k")).toBeNull();
  });
});

describe("isIdentifier (moved from EvidenceRail.test.tsx)", () => {
  it("marks numbers grouped by spaces and handles, never a sentence, an amount or a date", () => {
    expect(isIdentifier("+91 54019 27386")).toBe(true);
    expect(isIdentifier("7712 0100 9834 105")).toBe(true);
    expect(isIdentifier("418297365012")).toBe(true);
    expect(isIdentifier("secure.helpdesk.mh@okaxis")).toBe(true);
    expect(isIdentifier("12 Des 2026, 19.53 WIB")).toBe(false);
    expect(isIdentifier("I paid 50000 to them on the call")).toBe(false);
    expect(isIdentifier("12-12-2026")).toBe(false);
  });
});

// V3 final fix M2: the letter's sticky row on a phone is opaque paper, as the action bar is (T9b review E2): page text
// never shows through it
describe("Letter: the phone's sticky row", () => {
  it("is opaque paper, with no blur behind it", () => {
    const { container } = render(<Letter id="bank-letter" title="Complaint letter" text={"Dear Sir"} note="" needs={[]} file="bank-letter" lang="en" />);
    const row = container.querySelector("[data-letter-actions]")!;
    expect(row.className).toMatch(/(^|\s)max-md:bg-paper(\s|$)/);
    expect(row.className).not.toMatch(/bg-paper\/\d+/);
    expect(row.className).not.toMatch(/backdrop-blur/);
  });
});
