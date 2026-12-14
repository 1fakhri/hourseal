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
    expect(document.querySelector("#story.notice")).toHaveTextContent("You left the story out for now. The chronology is in your report.");
    expect(screen.queryByText("Needs you")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Write it" }));
    expect(screen.getByLabelText("What happened")).toHaveValue("It started when ");
    expect(screen.queryByRole("button", { name: "Leave the story out for now" })).toBeNull();
  });

  // report-in.html: once read, the card is an ink notice with the check and Edit (no green in HourSeal's own UI)
  it("read: an ink notice, its first sentence bold, Edit opens the card again", () => {
    const fields = [field("scam.narrative", "The story.", true), field("scam.timeline", "20 Nov 2026, 9:41 PM: paid", true)];
    render(<StoryCard fields={fields} rules={false} pending={[]} amountNote={null} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
    const notice = document.querySelector("#story.notice")!;
    expect(notice).toHaveTextContent("You've read your story and chronology. They're in your report.");
    expect(notice.querySelector("b")).toHaveTextContent("You've read your story and chronology.");
    expect(notice.querySelector("svg.icon")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "Read this before it goes in your report" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("heading", { name: "Read this before it goes in your report" })).toBeInTheDocument();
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

  // U8 item 2: the story names an identifier no confirmed receipt shows as where the money went (storyCheck.ts)
  describe("a payment destination the receipt does not show", () => {
    const story = field("scam.narrative", "I transferred ₹49,999 using account 50100482916375.", false);
    const timeline = field("scam.timeline", "20 Nov 2026, 10:05 PM: I transferred ₹49,999.", false);
    const flag = { key: "scam.narrative" as const, said: "50100482916375", paid: ["secure.helpdesk.mh@okaxis"] };
    const NOTE = "The story says you paid to 50100482916375. Your receipt shows secure.helpdesk.mh@okaxis. Edit the story before it goes in.";

    it("says so, and the story can't be marked read until the user keeps it as written", () => {
      const onRead = vi.fn();
      render(<StoryCard fields={[story, timeline]} rules={false} pending={[story, timeline]} amountNote={null} paidTo={[flag]} onRead={onRead} onLeaveOut={() => {}} onEdit={() => null} />);
      expect(screen.getByText(NOTE)).toBeVisible();
      expect(screen.queryByRole("button", { name: "I've read it" })).toBeNull();
      // editing stays open, and so does leaving the story out
      expect(screen.getByRole("button", { name: "Edit What happened" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Leave the story out for now" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Keep it as written" }));
      expect(screen.queryByText(NOTE)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "I've read it" }));
      expect(onRead).toHaveBeenCalledOnce();
    });

    it("an edited story has no note (an edit confirms it); the chronology is read as before", () => {
      const edited = { ...story, value: "I paid ₹49,999 to secure.helpdesk.mh@okaxis.", source: { kind: "user" as const }, confirmed: true };
      render(<StoryCard fields={[edited, timeline]} rules={false} pending={[timeline]} amountNote={null} paidTo={[flag]} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
      expect(screen.queryByText(NOTE)).toBeNull();
      expect(screen.getByRole("button", { name: "I've read the chronology" })).toBeVisible();
    });

    // U8 fix round 1, Minor 4: keeping one flag never hides a different one that comes later (a receipt corrected)
    it("a new flag after Keep it as written shows again", () => {
      const props = { rules: false, pending: [story, timeline], amountNote: null, onRead: () => {}, onLeaveOut: () => {}, onEdit: () => null };
      const { rerender } = render(<StoryCard fields={[story, timeline]} paidTo={[flag]} {...props} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep it as written" }));
      expect(screen.queryByText(NOTE)).toBeNull();
      const other = { ...flag, paid: ["secure.desk@okicici"] };
      rerender(<StoryCard fields={[story, timeline]} paidTo={[other]} {...props} />);
      expect(screen.getByText("The story says you paid to 50100482916375. Your receipt shows secure.desk@okicici. Edit the story before it goes in.")).toBeVisible();
      expect(screen.queryByRole("button", { name: "I've read it" })).toBeNull();
      // the kept one, back again, stays kept
      rerender(<StoryCard fields={[story, timeline]} paidTo={[flag]} {...props} />);
      expect(screen.queryByText(NOTE)).toBeNull();
    });

    it("names the chronology when the line is there, and every receipt's payee", () => {
      const f = { key: "scam.timeline" as const, said: "5550001112", paid: ["7712 0100 9834 105", "0231847562"] };
      render(<StoryCard fields={[story, timeline]} country="id" rules={false} pending={[story, timeline]} amountNote={null} paidTo={[f]} onRead={() => {}} onLeaveOut={() => {}} onEdit={() => null} />);
      expect(screen.getByText("The chronology says you paid to 5550001112. Your receipts show 7712 0100 9834 105 and 0231847562. Edit the chronology before it goes in.")).toBeVisible();
      expect(screen.queryByRole("button", { name: "I've read it" })).toBeNull();
    });
  });
});
