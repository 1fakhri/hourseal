import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { CallCard } from "./CallCard";

const card = { number: "1930", lines: [{ text: "I lost ₹49,999 to a UPI fraud.", missing: false }] };
const base: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: false, status: "report" };

describe("CallCard on the report", () => {
  // the call has one rank everywhere (taste-7 ruling 6): the filled primary until it is logged (Seal waits as a
  // secondary meanwhile), then a secondary way to call again
  it("renders Call 1930 as the filled primary before the call is logged", () => {
    render(<CallCard card={card as never} c={base} update={vi.fn()} />);
    const call = screen.getByRole("link", { name: /Call 1930/ });
    expect(call).toHaveAttribute("href", "tel:1930");
    expect(call.className).toMatch(/(^|\s)btn-primary(\s|$)/);
  });
  it("renders Call 1930 as a secondary action after the call is logged", () => {
    render(<CallCard card={card as never} c={{ ...base, calledAt: "2026-12-07T08:30:00.000Z" }} update={vi.fn()} />);
    const call = screen.getByRole("link", { name: /Call 1930/ });
    expect(call).toHaveAttribute("href", "tel:1930");
    expect(call.className).not.toMatch(/(^|\s)btn-primary(\s|$)/);
    expect(call.className).toMatch(/(^|\s)btn-secondary(\s|$)/);
  });
});
