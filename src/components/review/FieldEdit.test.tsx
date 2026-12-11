// U9 item 2 (mock-judge round 1, fix item 3): the examples in the edit flow follow the case's country. A tester typed
// "abc" as an amount on the Indonesian case and was told "for example 49,999", an Indian amount (shot 11).
import { describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { formatAmount } from "@/lib/case/format";
import type { CountryCode } from "@/lib/checks/crossChecks";
import { InlineEdit, parseInput } from "./FieldEdit";

const TZ: Record<CountryCode, string> = { in: "Asia/Kolkata", id: "Asia/Jakarta" };
// the example each country's help gives, as the app itself writes that amount (₹49,999 is the India demo receipt's
// amount; Rp 2.500.000 is the Indonesia demo's first transfer)
const EXAMPLE: Record<CountryCode, string> = { in: "49,999", id: "2.500.000" };
const amount = { key: "payment.amount" as const, label: "Amount" };

function edit(country: CountryCode, f: { key: "payment.amount" | "victim.bank"; label: string } = amount) {
  render(<InlineEdit f={f} country={country} initial="" onSave={(raw) => parseInput(f, raw, country, TZ[country])[1]} />);
}

describe.each(["in", "id"] as const)("amount examples on a %s case (U9)", (country) => {
  it("the example is written the way this country writes amounts", () => {
    expect(formatAmount(EXAMPLE[country].replace(/[.,]/g, ""), country)).toContain(EXAMPLE[country]);
  });

  it("the help text gives this country's example", () => {
    edit(country);
    expect(screen.getByText(`As on your receipt, for example ${EXAMPLE[country]}`)).toBeInTheDocument();
  });

  it("the error for a wrong amount gives this country's example", () => {
    edit(country);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "abc" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(`Enter the amount in digits, for example ${EXAMPLE[country]}`);
  });

  it("the parser accepts what the example tells people to type, with or without the grouping", () => {
    const want = EXAMPLE[country].replace(/[.,]/g, "");
    expect(parseInput(amount, EXAMPLE[country], country, TZ[country])).toEqual([want, null]);
    expect(parseInput(amount, want, country, TZ[country])).toEqual([want, null]);
  });
});

describe("the bank field's help follows the country (U9)", () => {
  it("India: the 1930 operator; Indonesia: no 1930, no Indian bank", () => {
    const bank = { key: "victim.bank" as const, label: "Your bank" };
    edit("in", bank);
    expect(screen.getByText("The 1930 operator will ask for it.")).toBeInTheDocument();
    cleanup();
    edit("id", bank);
    expect(document.body.textContent).not.toMatch(/1930|State Bank of India/);
    expect(screen.getByText("The IASC report asks for it.")).toBeInTheDocument();
  });
});
