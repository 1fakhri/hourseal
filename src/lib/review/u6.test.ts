// U6: defects from the post-U5 production capture. The demo cases through the device pipeline (testkit), as U4/U5.
import { describe, expect, it } from "vitest";
import { rulesExtract } from "@/lib/ai/rules";
import { displayTimeline } from "./buildFields";
import { chronologyText, eventText } from "@/lib/playbooks/render";
import { india } from "./testkit";

describe("U6 item 6: a shortened chronology quote", () => {
  it("the India demo's 9:44 PM message is cut at a word and ends with … inside the quote", () => {
    const i = india();
    const ev = displayTimeline(i.x, i.map).events.find((e) => e.summary.includes("digital arrest"))!;
    const line = eventText(ev);
    expect(line).toMatch(/^Mumbai Cyber Cell \(other person\) wrote: “Your Aadhaar .* including family\. Any…”$/);
    expect(line).not.toContain("violatio”");
    // the report's chronology carries it the same way
    expect(chronologyText([ev], "Asia/Kolkata")).toContain("including family. Any…”");
  });

  it("a long message is never cut inside a word or a token, and the cut is marked with …", () => {
    const words = Array.from({ length: 60 }, (_, k) => `word${k}`).join(" ");
    const chat = [
      "m1 | 2026-11-20 21:00 +05:30 | [NAME-2]: pay [UPI-1] now",
      `m2 | 2026-11-20 21:01 +05:30 | [NAME-2]: ${words} [UPI-1] ${words}`,
    ].join("\n");
    const x = rulesExtract({ country: "in", chat, receipt: {}, victimSender: "[NAME-1]" });
    const s = x.timeline.find((e) => e.sourceIds[0] === "m2")!.summary;
    expect(s.length).toBeLessThanOrEqual(200);
    expect(s).toMatch(/ (word\d+|\[UPI-1\])…$/);
    const ev = { at: "2026-11-20T21:01+05:30", summary: s, quoted: true as const, actor: "scammer" };
    expect(eventText(ev)).toMatch(/…”$/);
  });

  it("a message that fits is quoted whole, with no …", () => {
    const i = india();
    const ev = displayTimeline(i.x, i.map).events.find((e) => e.summary.startsWith("What? I have not sent"))!;
    expect(eventText(ev)).toBe("I wrote: “What? I have not sent any parcel. There must be a mistake.”");
  });
});
