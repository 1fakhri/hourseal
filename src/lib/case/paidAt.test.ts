// F3: "Paid at" follows the confirmed receipt time when the user did not set one.
import { describe, expect, it } from "vitest";
import type { ReviewField } from "@/lib/review/buildFields";
import type { LocalCase } from "@/lib/store/db";
import { paidAtFromReceipt } from "./paidAt";

const c = (over: Partial<LocalCase> = {}): LocalCase => ({
  id: "c1",
  country: "in",
  role: "victim",
  tz: "Asia/Kolkata",
  openedAt: "2026-11-29T13:35:00.000Z",
  isDemo: false,
  status: "report",
  ...over,
});
const time = (value: string, source: ReviewField["source"] = { kind: "receipt", fileId: "r1" }): ReviewField => ({
  id: `t:${value}`,
  key: "payment.time",
  label: "When you paid",
  value,
  source,
  status: "ok",
  confirmed: true,
});

describe("paidAtFromReceipt", () => {
  it("fills an unknown payment time from the earliest receipt time", () => {
    const at = paidAtFromReceipt(c(), [time("2026-11-20T21:56:04+07:00"), time("2026-11-20T21:41:35+07:00")]);
    expect(at).toBe("2026-11-20T14:41:35.000Z");
  });

  it("replaces the default 'now' the user never changed", () => {
    expect(paidAtFromReceipt(c({ scamAt: "2026-11-29T13:35:00.000Z", scamAtSource: "default" }), [time("2026-11-20T21:41:00+05:30")])).toBe(
      "2026-11-20T16:11:00.000Z",
    );
  });

  it("never overrides a time the user gave, a demo case, or a case from before the source was kept", () => {
    const fs = [time("2026-11-20T21:41:00+05:30")];
    expect(paidAtFromReceipt(c({ scamAt: "2026-11-29T13:00:00.000Z", scamAtSource: "user" }), fs)).toBeNull();
    expect(paidAtFromReceipt(c({ scamAt: "2026-11-29T13:00:00.000Z", scamAtSource: "demo" }), fs)).toBeNull();
    expect(paidAtFromReceipt(c({ scamAt: "2026-11-29T13:00:00.000Z" }), fs)).toBeNull();
  });

  it("only a receipt's time counts, and nothing changes when it already matches", () => {
    expect(paidAtFromReceipt(c(), [time("2026-11-20T21:41:00+05:30", { kind: "chat", messageId: "m3" })])).toBeNull();
    expect(paidAtFromReceipt(c({ scamAt: "2026-11-20T16:11:00.000Z", scamAtSource: "receipt" }), [time("2026-11-20T21:41:00+05:30")])).toBeNull();
  });
});
