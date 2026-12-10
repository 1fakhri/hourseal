// U3 (U2 review follow-up): the verify page's title states a sealed time only once the timestamp has verified, and
// then the time the timestamp itself proves (never the record's own column while it is still being checked).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { PublicPack } from "@/lib/verify/pack";
import { packTitle, sealedLocal } from "@/lib/verify/title";

type Result = { ok: boolean; tsaTime?: Date; tsa?: string; authority?: string; reason?: string };
let settle: (r: Result) => void = () => {};
vi.mock("@/lib/tsa/verify", () => ({ verifyTimestamp: () => new Promise<Result>((r) => (settle = r)) }));
vi.mock("@/lib/pack/manifest", async (orig) => ({
  ...(await orig<typeof import("@/lib/pack/manifest")>()),
  manifestSha256: async () => "f".repeat(64),
}));

const pack = {
  version: 1,
  manifest: { playbookId: "in", files: [] } as unknown as PublicPack["manifest"],
  manifestSha256: "f".repeat(64),
  tsr: "",
  tsa: "FreeTSA",
  tsaTime: "2026-12-09T18:59:10.000Z",
} satisfies PublicPack;

const title = () => screen.getByTestId("pack-title").textContent;

describe("verify page title (U3)", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("while the stamp is checking: no time; once it verifies: the verified time; if it fails: no time", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    const { VerifyDrop } = await import("./VerifyDrop");
    const { unmount } = render(<VerifyDrop pack={pack} />);
    await act(async () => {});
    expect(title()).toBe(packTitle(pack, false));
    expect(title()).not.toMatch(/\d/);

    // the timestamp proves a time other than the record's column: the title shows the proven one
    const proven = new Date("2026-12-09T19:30:00.000Z");
    await act(async () => settle({ ok: true, tsaTime: proven, tsa: "FreeTSA", authority: "FreeTSA" }));
    expect(title()).toBe(packTitle({ manifest: pack.manifest, tsaTime: proven.toISOString() }));
    expect(title()).toContain(sealedLocal({ manifest: pack.manifest, tsaTime: proven.toISOString() }).time);
    expect(title()).not.toContain(sealedLocal(pack).time);
    unmount();

    render(<VerifyDrop pack={pack} />);
    await act(async () => {});
    await act(async () => settle({ ok: false, reason: "bad" }));
    expect(title()).toBe(packTitle(pack, false));
  });
});
