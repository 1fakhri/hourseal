import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { CallCard } from "./CallCard";

const card = { number: "1930", lines: [{ text: "I lost ₹49,999 to a UPI fraud.", missing: false }] };
const base: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: false, status: "report" };

describe("CallCard on the report", () => {
  // ruling R5: Seal is the action bar's one primary from 721 px, and on a phone the bar holds "Call 1930" until the call
  // is logged; so the script's own call is a secondary, hidden on a phone until then
  it("Step 1: the script as an ordered .script list, Copy the script in its head, the call a secondary", () => {
    const { container } = render(<CallCard card={card as never} c={base} update={vi.fn()} step={1} />);
    expect(screen.getByRole("region", { name: "Say this to the 1930 operator" })).toBeInTheDocument();
    expect(container.querySelector(".block-head .label")).toHaveTextContent("Step 1");
    expect(container.querySelector("ol.script > li")).toHaveTextContent("I lost ₹49,999 to a UPI fraud.");
    expect(screen.getByRole("button", { name: "Copy the script" })).toBeInTheDocument();
    const call = screen.getByRole("link", { name: /Call 1930/ });
    expect(call).toHaveAttribute("href", "tel:1930");
    expect(call.className).toMatch(/(^|\s)btn-line(\s|$)/);
    expect(call.className).toMatch(/max-md:hidden/);
    expect(screen.getByRole("button", { name: "I've called 1930" })).toBeInTheDocument();
  });
  it("after the call is logged it says when, and the call stays on every width", () => {
    render(<CallCard card={card as never} c={{ ...base, calledAt: "2026-12-07T08:30:00.000Z" }} update={vi.fn()} />);
    const call = screen.getByRole("link", { name: /Call 1930/ });
    expect(call.className).not.toMatch(/btn-primary|max-md:hidden/);
    expect(screen.getByRole("status")).toHaveTextContent(/^You called 1930 at /);
    expect(screen.queryByRole("button", { name: "I've called 1930" })).toBeNull();
  });
});
