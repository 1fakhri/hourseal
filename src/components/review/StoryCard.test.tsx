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

  // U4 item 4: an Indonesian case's story and chronology are in Indonesian, because the forms need it
  it("Indonesia: says the AI's text is in Indonesian for the forms, and names the scam type as the forms do", () => {
    const fields = [
      { ...field("scam.type", "Fake bank customer service", true), code: "fake_bank_cs" },
      field("scam.narrative", "Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara.", false),
      field("scam.timeline", "20 Nov 2026 pukul 21.16 WIB: Pelaku meminta kode OTP.", false),
    ];
    render(<StoryCard fields={fields} country="id" rules={false} pending={fields.slice(1)} amountNote={null} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
    expect(screen.getByText(/The AI wrote this in Indonesian from your chat, because the IASC form and the police need it\./)).toBeVisible();
    expect(screen.getByText("Customer service bank palsu (Fake bank customer service)")).toBeVisible();
  });

  it("Indonesia: an AI story the form cannot use is written in the user's own words, in Indonesian", () => {
    const own = { ...field("scam.narrative", "", false), ownWords: true as const };
    const fields = [own, field("scam.timeline", "20 Nov 2026 pukul 21.16 WIB: Saya menulis: “Halo”", false)];
    render(<StoryCard fields={fields} country="id" rules={false} pending={fields} amountNote={null} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
    expect(screen.getByText(/Tell what happened in your own words, in Indonesian/)).toBeVisible();
    expect(screen.getByLabelText("What happened")).toHaveValue("Awalnya, ");
    // reading the chronology never stands in for writing the story
    expect(screen.getByRole("button", { name: "I've read the chronology" })).toBeVisible();
  });
});
