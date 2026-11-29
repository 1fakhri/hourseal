// @vitest-environment jsdom
// F3 blocker 1: the verify link on the pack is built from the deployed origin, never localhost in production.
import { afterEach, describe, expect, it, vi } from "vitest";
import { shortVerifyUrl, siteOrigin, verifyUrlOf } from "./data";

afterEach(() => vi.unstubAllEnvs());

describe("verify link", () => {
  it("uses NEXT_PUBLIC_SITE_URL when set (trailing slash dropped)", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://goldenhour-help.vercel.app/");
    expect(siteOrigin()).toBe("https://goldenhour-help.vercel.app");
    expect(verifyUrlOf("HN_S_v-ERRL3SMLtSn7TPA")).toBe("https://goldenhour-help.vercel.app/verify/HN_S_v-ERRL3SMLtSn7TPA");
  });

  it("else the origin the user opened the app on, even when Vercel names another production domain", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL", "goldenhour-mu.vercel.app");
    expect(siteOrigin()).toBe(window.location.origin); // jsdom: local development stays local
  });

  it("is shown shortened: host, path and the start of the code", () => {
    expect(shortVerifyUrl("https://goldenhour-help.vercel.app/verify/HN_S_v-ERRL3SMLtSn7TPA")).toBe("goldenhour-help.vercel.app/verify/HN_S_v…");
    expect(shortVerifyUrl("http://localhost:3000/verify/abc")).toBe("localhost:3000/verify/abc");
  });
});
