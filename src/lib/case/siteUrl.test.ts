// @vitest-environment jsdom
// F3 blocker 1: the verify link on the pack is built from the deployed origin, never localhost in production.
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_URL, shortVerifyUrl, siteOrigin, verifyUrlOf } from "./data";

afterEach(() => vi.unstubAllEnvs());

describe("verify link", () => {
  it("uses NEXT_PUBLIC_SITE_URL when set (trailing slash dropped)", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://hourseal.vercel.app/");
    expect(siteOrigin()).toBe("https://hourseal.vercel.app");
    expect(verifyUrlOf("HN_S_v-ERRL3SMLtSn7TPA")).toBe("https://hourseal.vercel.app/verify/HN_S_v-ERRL3SMLtSn7TPA");
  });

  it("else the production domain: never the origin the app was opened on (UI gate 2, B1)", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL", "example.vercel.app");
    expect(window.location.origin).not.toBe(SITE_URL); // jsdom runs on localhost
    expect(siteOrigin()).toBe(SITE_URL);
    expect(verifyUrlOf("abc")).toBe(`${SITE_URL}/verify/abc`);
  });

  it("is shown shortened: host, path and the start of the code", () => {
    expect(shortVerifyUrl("https://hourseal.vercel.app/verify/HN_S_v-ERRL3SMLtSn7TPA")).toBe("hourseal.vercel.app/verify/HN_S_v…");
    expect(shortVerifyUrl("http://localhost:3000/verify/abc")).toBe("localhost:3000/verify/abc");
  });
});
