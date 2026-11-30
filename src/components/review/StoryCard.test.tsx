// F4 round 1: the story is never required. "Leave the story out for now" is offered while it is unread (with or
// without the AI), and a left-out story says so and can be written later.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReviewField } from "@/lib/review/buildFields";
import { StoryCard } from "./StoryCard";

const field = (key: ReviewField["key"], value: string, confirmed: boolean): ReviewField => ({ id: key, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed });

describe("StoryCard", () => {
  for (const rules of [false, true])
    it(`offers "Leave the story out for now" while the story is unread (${rules ? "rules fallback" : "AI"})`, () => {
      const onLeaveOut = vi.fn();
      const fields = [field("scam.narrative", "The AI's story.", false), field("scam.timeline", "20 Nov 2026, 9:41 PM: paid", true)];
      render(<StoryCard fields={fields} rules={rules} pending={[fields[0]]} amountNote={null} onRead={() => {}} onLeaveOut={onLeaveOut} onEdit={() => null} />);
      fireEvent.click(screen.getByRole("button", { name: "Leave the story out for now" }));
      expect(onLeaveOut).toHaveBeenCalledOnce();
    });

  it("a left-out story is said plainly, nothing is pending, and it can be written later", () => {
    const fields = [field("scam.narrative", "", true), field("scam.timeline", "20 Nov 2026, 9:41 PM: paid", true)];
    render(<StoryCard fields={fields} rules pending={[]} amountNote={null} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
    expect(screen.getByText("You left the story out for now. The chronology is in your report.")).toBeVisible();
    expect(screen.queryByText("Needs you")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Write it" }));
    expect(screen.getByLabelText("What happened")).toHaveValue("It started when ");
    expect(screen.queryByRole("button", { name: "Leave the story out for now" })).toBeNull();
  });
});
