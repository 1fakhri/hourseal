// U3 (U2 review follow-up): the verify page's title states a sealed time only once the timestamp has verified, and
// then the time the timestamp itself proves (never the record's own column while it is still being checked).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { fmt, t } from "@/i18n";
import { sha256Hex } from "@/lib/evidence/hash";
import type { PublicPack } from "@/lib/verify/pack";
import { packTitle, sealedLocal } from "@/lib/verify/title";
import { VerifyDrop } from "./VerifyDrop";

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

// U9 item 1 (mock-judge round 1, fix item 1): each drop is its own check. A tester dropped the 2 sealed files, then a
// batch with one tampered copy, and saw "4 files checked. 3 unchanged, 1 different" with the first two listed twice.
describe("verify drop: each batch is its own check (U9)", () => {
  // jsdom has no scrollIntoView; patch it per test and put the global back afterwards
  const hadScroll = "scrollIntoView" in Element.prototype;
  const origScroll = Element.prototype.scrollIntoView;
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    if (hadScroll) Element.prototype.scrollIntoView = origScroll;
    else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  const file = (name: string, body: string, lastModified = 1) => new File([body], name, { type: "image/png", lastModified });

  async function setup() {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    // jsdom has no layout: the verdict's scroll into view is a no-op here
    if (!hadScroll) Element.prototype.scrollIntoView = () => {};
    const a = file("receipt.png", "sealed receipt bytes");
    const b = file("chat.png", "sealed chat bytes!");
    const files = [
      { name: "Receipt 1", kind: "receipt", mime: "image/png", size: a.size, sha256: await sha256Hex(a) },
      { name: "Screenshot 1", kind: "screenshot", mime: "image/png", size: b.size, sha256: await sha256Hex(b) },
    ];
    const sealedPack = { ...pack, manifest: { ...pack.manifest, files } as unknown as PublicPack["manifest"] };
    render(<VerifyDrop pack={sealedPack} />);
    await act(async () => {});
    await act(async () => settle({ ok: true, tsaTime: new Date(pack.tsaTime), tsa: "FreeTSA", authority: "FreeTSA" }));
    const drop = async (...list: File[]) => {
      await act(async () => {
        fireEvent.change(screen.getByLabelText(t.verify.drop.chooseLabel), { target: { files: list } });
      });
      // hashing is async: wait until no row is still "Checking"
      await waitFor(() => expect(screen.queryByText(t.verify.row.checking)).toBeNull());
    };
    return { a, b, drop };
  }

  // the screen-reader summary line (the page's one aria-live paragraph)
  const summary = () => document.querySelector("p[role=status][aria-live]")?.textContent;
  const rowNames = () =>
    within(screen.getAllByRole("list", { name: t.verify.resultsLabel }).at(-1)!)
      .getAllByRole("listitem")
      .map((li) => li.querySelector("span span")?.textContent);

  it("a second batch replaces the first: its verdict, its rows and the sealed-files list count only that batch", async () => {
    const { a, b, drop } = await setup();
    await drop(a, b);
    expect(summary()).toBe("2 files checked. 2 unchanged, 0 different.");
    expect(rowNames()).toEqual(["receipt.png", "chat.png"]);

    // a tampered copy of the chat: one byte changed, same name and size
    const tampered = file("chat.png", "sealed chat byteZ!", 2);
    expect(tampered.size).toBe(b.size);
    await drop(a, tampered);
    expect(summary()).toBe("2 files checked. 1 unchanged, 1 different.");
    expect(rowNames()).toEqual(["receipt.png", "chat.png"]);
    expect(screen.getByTestId("verdict")).toHaveAttribute("data-verdict", "different");
    // the sealed-files list reflects this batch only: the chat was not matched by it
    expect(screen.getByText(fmt(t.verify.sealedNotChecked, { matched: 1, total: 2 }))).toBeInTheDocument();
    expect(screen.getByText("Screenshot 1")).toBeInTheDocument();
  });

  it("the same file twice in one batch is listed and counted once", async () => {
    const { a, drop } = await setup();
    await drop(a, a);
    expect(summary()).toBe("1 file checked. 1 unchanged, 0 different.");
    expect(rowNames()).toEqual(["receipt.png"]);
  });

  it("two different files with identical name, size and modified time are both checked (dedupe is by content)", async () => {
    const { b, drop } = await setup();
    // same name, size and lastModified as the sealed chat, one byte different
    const twin = file("chat.png", "sealed chat byteZ!", 1);
    expect(twin.size).toBe(b.size);
    expect(twin.lastModified).toBe(b.lastModified);
    await drop(b, twin);
    expect(summary()).toBe("2 files checked. 1 unchanged, 1 different.");
    expect(rowNames()).toEqual(["chat.png", "chat.png"]);
    expect(screen.getByTestId("verdict")).toHaveAttribute("data-verdict", "different");
  });
});
