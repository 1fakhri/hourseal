// F3 blocker 3: the demo's chat and receipts are dated from the case's creation, so the golden-hour clock agrees
// with the evidence (paid about 12 minutes ago); the files are otherwise unchanged.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseTime } from "@/lib/checks/crossChecks";
import { formatClock } from "@/lib/case/format";
import { demoPaidAt, demoReceipts, demoTransferClock, retimeChat } from "./timeline";

const fixture = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const opened = "2026-11-30T09:35:27.512Z"; // 3:05 PM IST, 4:35 PM WIB
const stripTimes = (s: string) => s.replace(/^\d{2}\/\d{2}\/\d{4},? \d{2}[:.]\d{2} - /gm, "");

describe("India demo", () => {
  const tz = "Asia/Kolkata";
  const paid = demoPaidAt("in", opened);
  const chat = retimeChat(fixture("android-in.txt"), "in", opened);
  const msgs = parseWhatsAppExport(chat, { tz }).messages;

  it("was paid 12 minutes before the case opened, on the minute", () => {
    expect(paid).toBe("2026-11-30T09:23:00.000Z");
  });

  it("every chat message is before the case opened, in order, starting about 40 minutes before", () => {
    const at = msgs.map((m) => Date.parse(m.at));
    expect(at.every((x) => x <= Date.parse(opened))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const first = (Date.parse(opened) - at[0]) / 60_000;
    expect(first).toBeGreaterThan(35);
    expect(first).toBeLessThan(45);
  });

  it("the 'I have transferred' message comes a minute after the receipt's time", () => {
    const sent = msgs.find((m) => m.text.includes("I have transferred ₹50,000"))!;
    expect((Date.parse(sent.at) - Date.parse(paid)) / 60_000).toBe(1);
  });

  it("the /demo chooser's bubble time is the time the chat's 'I have transferred' line shows (fix wave 15 Dec)", () => {
    const sent = msgs.find((m) => m.text.includes("I have transferred ₹50,000"))!;
    expect(demoTransferClock("in", opened)).toBe(formatClock(sent.at, tz));
    expect(demoTransferClock("in", opened)).toBe("2:54 PM");
  });

  it("only the timestamps changed; the planted ₹49,999 vs ₹50,000 mismatch is still there", () => {
    expect(stripTimes(chat)).toBe(stripTimes(fixture("android-in.txt")));
    expect(chat).toContain("I have transferred ₹50,000 just now.");
    const [r] = demoReceipts("in", opened);
    expect(r.rows.map((x) => x.join(" ")).join("\n")).toContain("Date and time 30 Nov 2026, 2:53 PM");
    expect(r.amount).toBe("₹49,999.00");
    expect(parseTime("30 Nov 2026, 2:53 PM", tz)).toBe(Date.parse(paid));
  });
});

describe("Indonesia demo", () => {
  const tz = "Asia/Jakarta";
  const paid = demoPaidAt("id", opened);
  const chat = retimeChat(fixture("android-id.txt"), "id", opened);
  const msgs = parseWhatsAppExport(chat, { tz }).messages;
  const [r1, r2] = demoReceipts("id", opened);

  it("the first transfer was 12 minutes before the case opened; the second a few minutes later, still before", () => {
    expect(paid).toBe("2026-11-30T09:23:27.000Z");
    const t2 = parseTime(r2.time, tz)!;
    expect(t2).toBeGreaterThan(Date.parse(paid));
    expect(t2).toBeLessThan(Date.parse(opened));
    expect(parseTime(r1.time, tz)).toBe(Date.parse(paid));
  });

  it("two accounts, two receipts, reference numbers dated like the receipts", () => {
    expect(r1.rows).toContainEqual(["No. rekening", "7712 0100 9834 105"]);
    expect(r2.rows).toContainEqual(["No. rekening", "0231847562"]);
    expect(r1.time).toBe("30/11/2026 16:23:27 WIB");
    expect(r1.rows).toContainEqual(["No. referensi", "20261130162327881"]);
    expect(r2.amount).toBe("Rp 1.500.000");
  });

  it("every message is before the case opened and in order; only the timestamps changed", () => {
    const at = msgs.map((m) => Date.parse(m.at));
    expect(at.every((x) => x <= Date.parse(opened))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(stripTimes(chat)).toBe(stripTimes(fixture("android-id.txt")));
    const second = msgs.find((m) => m.text.startsWith("Sudah saya transfer lagi"))!;
    expect(Math.abs(Date.parse(second.at) - parseTime(r2.time, tz)!)).toBeLessThan(60_000);
  });

  it("works across midnight (dates move with the times)", () => {
    const late = "2026-11-30T17:05:00.000Z"; // 00:05 WIB on 1 Dec
    const c = retimeChat(fixture("android-id.txt"), "id", late);
    expect(c).toMatch(/^30\/11\/2026 23\.\d{2} - /m);
    expect(c).toMatch(/^01\/12\/2026 00\.0\d - /m);
  });
});
