// "Seal a new version": the report knows when what it would print is no longer what the current seal holds.
import { describe, expect, it } from "vitest";
import type { ReviewField } from "@/lib/review/buildFields";
import { fieldsChangedSince } from "./data";

const f = (id: string, value: string, extra: Partial<ReviewField> = {}): ReviewField =>
  ({ id, key: id.split(":")[0], label: id, value, source: { kind: "user" }, status: "ok", confirmed: true, ...extra }) as ReviewField;

describe("fieldsChangedSince", () => {
  const sealed = [f("payment.amount", "49999"), f("narrative.story", "They called me."), f("suspect.upi:0", "a@oksbi")];
  it("is false for the same details, whatever their order or confirm marks", () => {
    expect(fieldsChangedSince({ fields: sealed }, [...sealed].reverse().map((x) => ({ ...x, confirmed: false })))).toBe(false);
  });
  it("is true when a value, the story, or the set of details changed", () => {
    expect(fieldsChangedSince({ fields: sealed }, sealed.map((x) => (x.id === "payment.amount" ? { ...x, value: "45000" } : x)))).toBe(true);
    expect(fieldsChangedSince({ fields: sealed }, sealed.map((x) => (x.id === "narrative.story" ? { ...x, value: "They called me twice." } : x)))).toBe(true);
    expect(fieldsChangedSince({ fields: sealed }, sealed.slice(0, 2))).toBe(true);
  });
});
