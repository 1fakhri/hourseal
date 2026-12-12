// UI gate 2 M13 / m12: the verify page names the pack neutrally, with the sealer's local time first.
import { describe, expect, it } from "vitest";
import { formatWhen } from "@/lib/case/format";
import type { Manifest } from "@/lib/pack/manifest";
import { COUNTRY_TZ, packTitle, sealedLocal } from "./title";

const tsaTime = "2026-12-09T18:59:10.000Z";
const pack = (playbookId: "in" | "id") => ({ manifest: { playbookId } as Manifest, tsaTime });

describe("verify case title", () => {
  it("India: country, payment kind and the sealed time in India time", () => {
    const local = formatWhen(tsaTime, COUNTRY_TZ.in);
    expect(packTitle(pack("in"))).toBe(`UPI payment in India, sealed ${local} India time`);
    expect(local).toBe("10 Dec 2026, 12:29 AM"); // 18:59 UTC is 00:29 IST the next day
  });
  it("Indonesia: Jakarta time", () => {
    expect(sealedLocal(pack("id"))).toEqual({ time: formatWhen(tsaTime, COUNTRY_TZ.id), zone: "Jakarta time" });
    expect(packTitle(pack("id"))).toMatch(/^Bank transfer in Indonesia, sealed 10 Dec 2026, 1:59 AM Jakarta time$/);
  });
  it("a seal that did not verify: no time is stated", () => {
    expect(packTitle(pack("in"), false)).toBe("UPI payment in India");
  });
  it("carries no digits beyond the date and time", () => {
    expect(packTitle(pack("in")).replace(formatWhen(tsaTime, COUNTRY_TZ.in), "")).not.toMatch(/\d/);
  });
});
