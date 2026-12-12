import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { CallCard } from "./CallCard";

const card = { number: "1930", lines: [{ text: "I lost ₹49,999 to a UPI fraud.", missing: false }] };
const base: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: false, status: "report" };

describe("CallCard on the report", () => {
  // Seal is the one filled primary on the report; the case home owns the filled "Call 1930"
  it.each([
    ["before the call is logged", base],
    ["after the call is logged", { ...base, calledAt: "2026-12-07T08:30:00.000Z" }],
  ])("renders Call 1930 as a secondary action %s", (_, c) => {
    render(<CallCard card={card as never} c={c} update={vi.fn()} />);
    const call = screen.getByRole("link", { name: /Call 1930/ });
    expect(call).toHaveAttribute("href", "tel:1930");
    expect(call.className).not.toMatch(/(^|\s)btn-primary(\s|$)/);
    expect(call.className).toMatch(/(^|\s)btn-secondary(\s|$)/);
  });
});
