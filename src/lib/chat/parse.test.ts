import { describe, expect, it } from "vitest";
import { adversarialBound, timeMs } from "@/lib/testing/timing";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseWhatsAppExport } from "./parse";

const fx = (n: string) => readFileSync(path.join(__dirname, "__fixtures__", n), "utf8");
const IN = { tz: "Asia/Kolkata" };

describe("parseWhatsAppExport", () => {
  it("parses android dmy", () => {
    const r = parseWhatsAppExport(fx("android-in.txt"), IN);
    expect(r.format).toBe("android");
    expect(r.dateOrder).toBe("dmy");
    const m = r.messages[2];
    expect(m.id).toBe("m3");
    expect(m.line).toBe(3);
    expect(m.sender).toBe("Mumbai Cyber Cell");
    expect(m.at).toBe("2026-11-20T21:41:00+05:30");
    expect(m.system).toBe(false);
    expect(r.senders).toEqual(["Mumbai Cyber Cell", "Meera Iyer"]);
    expect(r.messages[0].system).toBe(true);
    expect(r.messages[0].sender).toBe("");
  });

  it("parses ios bracket format", () => {
    const r = parseWhatsAppExport(fx("ios-in.txt"), IN);
    expect(r.format).toBe("ios");
    const m = r.messages[1];
    expect(m.sender).toBe("Mumbai Cyber Cell");
    expect(m.at).toBe("2026-11-20T21:41:05+05:30");
    expect(m.text.startsWith("Madam")).toBe(true);
  });

  it("parses 12h clock", () => {
    const r = parseWhatsAppExport(fx("ios-12h.txt"), IN);
    expect(r.dateOrder).toBe("mdy");
    expect(r.messages[0].at).toBe("2026-11-20T21:41:05+05:30");
    expect(r.messages[2].at).toBe("2026-11-21T00:05:00+05:30");
    const a = parseWhatsAppExport("20/11/2026, 9:41\u202fpm - A: hi\n20/11/2026, 9:42 AM - A: yo", IN);
    expect(a.messages[0].at).toBe("2026-11-20T21:41:00+05:30");
    expect(a.messages[1].at).toBe("2026-11-20T09:42:00+05:30");
  });

  it("parses dotted times", () => {
    const r = parseWhatsAppExport(fx("android-id.txt"), { tz: "Asia/Jakarta" });
    expect(r.messages[1].sender).toBe("Dewi Lestari");
    expect(r.messages[1].at).toBe("2026-11-20T21:14:00+07:00");
    expect(r.messages[0].system).toBe(true);
    const ios = parseWhatsAppExport(fx("ios-in.txt"), IN);
    expect(ios.messages[5].at).toBe("2026-11-20T21:52:10+05:30");
  });

  it("strips bidi marks", () => {
    const r = parseWhatsAppExport(fx("ios-in.txt"), IN);
    expect(r.messages.some((m) => /[\u200e\u200f]/.test(m.text + m.sender))).toBe(false);
    expect(r.messages[0].sender).toBe("Meera Iyer");
  });

  it("keeps multi-line bodies", () => {
    const r = parseWhatsAppExport(fx("android-in.txt"), IN);
    const m = r.messages.find((x) => x.line === 5)!;
    expect(m.text.split("\n")).toHaveLength(3);
    expect(m.text).toContain("\nYou are under digital arrest.");
    expect(r.messages.find((x) => x.line === 6)).toBeUndefined();
    expect(r.messages[5].id).toBe("m8");
  });

  it("detects attachments", () => {
    const ios = parseWhatsAppExport(fx("ios-in.txt"), IN);
    expect(ios.messages[4].attachments).toEqual(["00000012-PHOTO-2026-11-20-21-50-41.jpg"]);
    const and = parseWhatsAppExport(fx("android-in.txt"), IN);
    const media = and.messages.find((m) => m.text.includes("<Media omitted>"))!;
    expect(media.attachments).toHaveLength(1);
    const img = and.messages.find((m) => m.text.includes("(file attached)"))!;
    expect(img.attachments).toEqual(["IMG-20261120-WA0007.jpg"]);
    expect(and.messages[2].attachments).toEqual([]);
  });

  it("infers dmy when a day > 12 appears", () => {
    const r = parseWhatsAppExport("05/11/2026, 10:00 - A: x\n13/11/2026, 10:00 - A: y", IN);
    expect(r.dateOrder).toBe("dmy");
    expect(r.ambiguous).toBe(false);
    expect(r.messages[0].at).toBe("2026-11-05T10:00:00+05:30");
  });

  it("flags ambiguous when no day > 12", () => {
    const r = parseWhatsAppExport("05/11/2026, 10:00 - A: x\n06/11/2026, 10:00 - A: y", IN);
    expect(r.ambiguous).toBe(true);
    expect(r.dateOrder).toBe("dmy");
    const o = parseWhatsAppExport("05/11/2026, 10:00 - A: x", { ...IN, dateOrder: "mdy" });
    expect(o.dateOrder).toBe("mdy");
    expect(o.messages[0].at).toBe("2026-05-11T10:00:00+05:30");
  });

  it("applies the given tz to produce ISO offsets", () => {
    const t = "20/11/2026, 21:41 - A: x";
    expect(parseWhatsAppExport(t, { tz: "Asia/Kolkata" }).messages[0].at).toBe("2026-11-20T21:41:00+05:30");
    expect(parseWhatsAppExport(t, { tz: "Asia/Jakarta" }).messages[0].at).toBe("2026-11-20T21:41:00+07:00");
    expect(parseWhatsAppExport(t, { tz: "America/New_York" }).messages[0].at).toBe("2026-11-20T21:41:00-05:00");
    expect(parseWhatsAppExport("20/07/2026, 21:41 - A: x", { tz: "America/New_York" }).messages[0].at).toBe("2026-07-20T21:41:00-04:00");
  });

  it("does not backtrack catastrophically on long whitespace headers", () => {
    const run = (pad: string) => () => {
      parseWhatsAppExport("1/1/26, 1:11" + pad.repeat(200_000), IN);
      parseWhatsAppExport("[1/1/26, 1:11" + pad.repeat(200_000), IN);
      parseWhatsAppExport("1/1/26, 1:11" + pad.repeat(9_000) + "x", IN);
    };
    const bound = adversarialBound(run("a"));
    expect(timeMs(run(" "))).toBeLessThan(bound);
  });

  it("keeps very long message bodies as their own message", () => {
    const body = "x".repeat(20_000);
    const a = parseWhatsAppExport(`20/11/2026, 21:40 - A: first
20/11/2026, 21:41 - B: ${body}
20/11/2026, 21:42 - A: after`, IN);
    expect(a.messages).toHaveLength(3);
    expect(a.messages[1].sender).toBe("B");
    expect(a.messages[1].at).toBe("2026-11-20T21:41:00+05:30");
    expect(a.messages[1].text).toBe(body);
    expect(a.messages[0].text).toBe("first");
    const i = parseWhatsAppExport(`[20/11/26, 9.40.00 PM] A: first
[20/11/26, 9.41.30 PM] B: ${body}`, IN);
    expect(i.messages).toHaveLength(2);
    expect(i.messages[1].sender).toBe("B");
    expect(i.messages[1].at).toBe("2026-11-20T21:41:30+05:30");
    expect(i.messages[1].text).toBe(body);
  });
});
