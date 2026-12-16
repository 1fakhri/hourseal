// U3 (U2 review follow-up): the verify page's title states a sealed time only once the timestamp has verified, and
// then the time the timestamp itself proves (never the record's own column while it is still being checked).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { fmt, t } from "@/i18n";
import { sha256Hex } from "@/lib/evidence/hash";
import { SEAL_INK } from "@/lib/seal/shape";
import { ICONS } from "@/ui/icons";
import type { PublicPack } from "@/lib/verify/pack";
import { packTitle, sealedLocal } from "@/lib/verify/title";
import { VerifyDrop } from "./VerifyDrop";

type Result = { ok: boolean; tsaTime?: Date; tsa?: string; authority?: string; reason?: string };
let settle: (r: Result) => void = () => {};
vi.mock("@/lib/tsa/verify", () => ({ verifyTimestamp: () => new Promise<Result>((r) => (settle = r)) }));
// a file named "unreadable.png" cannot be hashed (the "Couldn't read this file" path); every other file hashes as usual
vi.mock("@/lib/evidence/hash", async (orig) => {
  const real = await orig<typeof import("@/lib/evidence/hash")>();
  return {
    ...real,
    sha256Hex: (data: ArrayBuffer | Uint8Array | Blob) =>
      data instanceof File && data.name === "unreadable.png" ? Promise.reject(new Error("unreadable")) : real.sha256Hex(data),
  };
});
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
    within(screen.getByRole("table", { name: t.verify.resultsLabel }))
      .getAllByRole("row")
      .map((tr) => tr.querySelector("td b")?.textContent);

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

// Review Focus 6 (plan-v3, Task 8): each verdict in its own colour, never mixed. A seal that holds and its verdict are
// petrol; a broken seal and "different" are red; an unconfirmed timestamp is the red alert with no petrol anywhere; a
// file that can't be read is ink-2 with the alert icon, never amber. HourSeal's own UI has no green.
describe("verify verdicts in petrol and red (V3 T8)", () => {
  const hadScroll = "scrollIntoView" in Element.prototype;
  const origScroll = Element.prototype.scrollIntoView;
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    if (hadScroll) Element.prototype.scrollIntoView = origScroll;
    else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  const file = (name: string, body: string) => new File([body], name, { type: "image/png", lastModified: 1 });
  const GREEN = /0a7a47|text-ok|--ok\b/i;
  const AMBER = /7a4f00|text-needs/i;

  async function setup(stamp: "ok" | "failed" = "ok") {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    if (!hadScroll) Element.prototype.scrollIntoView = () => {};
    const a = file("receipt.png", "sealed receipt bytes");
    const b = file("chat.png", "sealed chat bytes!");
    const files = [
      { name: "receipt-1.png", kind: "receipt", mime: "image/png", size: a.size, sha256: await sha256Hex(a) },
      { name: "chat-export-1.zip", kind: "chat_export", mime: "application/zip", size: b.size, sha256: await sha256Hex(b) },
    ];
    const sealedPack = { ...pack, manifest: { ...pack.manifest, files } as unknown as PublicPack["manifest"] };
    const view = render(<VerifyDrop pack={sealedPack} />);
    await act(async () => {});
    await act(async () =>
      settle(stamp === "ok" ? { ok: true, tsaTime: new Date(pack.tsaTime), tsa: "DigiCert", authority: "DigiCert" } : { ok: false, reason: "bad" }),
    );
    const drop = async (...list: File[]) => {
      await act(async () => {
        fireEvent.change(screen.getByLabelText(t.verify.drop.chooseLabel), { target: { files: list } });
      });
      await waitFor(() => expect(screen.queryByText(t.verify.row.checking)).toBeNull());
    };
    return { a, b, files, drop, container: view.container };
  }
  const seal = (c: HTMLElement) => c.querySelector<SVGSVGElement>("svg.case-seal");
  const iconPaths = (el: Element) => [...el.querySelectorAll("svg.icon path")].map((p) => p.getAttribute("d"));

  it("none: the seal in ink with its caption, the sealed files not checked yet, Choose files the one primary", async () => {
    const { container } = await setup();
    expect(seal(container)).toHaveAttribute("data-mode", "ink");
    expect(screen.getByText(t.verify.seal.waiting)).toBeVisible();
    const table = screen.getByRole("table", { name: t.verify.sealedFiles });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toHaveTextContent(t.verify.notCheckedYet);
    const primaries = container.querySelectorAll(".btn-primary");
    expect(primaries).toHaveLength(1);
    expect(primaries[0]).toHaveTextContent(t.verify.drop.choose);
    expect(screen.queryByTestId("verdict")).toBeNull();
    // "Timestamp: Confirmed" is petrol (the class verify.css paints in --accent), never green
    expect(screen.getByTestId("stamp")).toHaveTextContent(t.verify.stamp.ok);
    expect(screen.getByTestId("stamp")).toHaveClass("ok");
    expect(container.innerHTML).not.toMatch(GREEN);
    // the title keeps its date and its time each on one line ("sealed 15 / Dec 2026" broke across lines)
    const kept = [...screen.getByTestId("pack-title").querySelectorAll(".nowrap")].map((x) => x.textContent);
    expect(kept).toEqual([expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/), expect.stringMatching(/^\d{1,2}:\d{2} [AP]M$/)]);
  });

  it("unchanged: the seal holds in petrol; 'Every sealed file matches.' in petrol with the check; rows with a petrol dot", async () => {
    const { a, b, drop, container } = await setup();
    await drop(a, b);
    const s = seal(container)!;
    expect(s).toHaveAttribute("data-mode", "holds");
    expect(s.querySelector(".seal-edge")).toHaveAttribute("fill", SEAL_INK.holds);
    expect(screen.getByText(t.verify.seal.whole)).toBeVisible();
    const v = screen.getByTestId("verdict");
    expect(v).toHaveAttribute("data-verdict", "unchanged");
    expect(v).toHaveClass("verdict", "holds");
    expect(within(v).getByRole("heading", { level: 2 })).toHaveTextContent(t.verify.verdict.allChecked);
    expect(v).toHaveTextContent(fmt(t.verify.verdict.allCheckedDetail, { n: 2 }));
    expect(iconPaths(v)).toEqual([(ICONS.check[0] as { d: string }).d]);
    const rows = within(screen.getByRole("table", { name: t.verify.resultsLabel })).getAllByRole("row");
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toHaveTextContent(t.verify.row.unchanged);
      expect(r.querySelector(".status.sealed > i")).not.toBeNull();
    }
    expect(container.innerHTML).not.toMatch(GREEN);
  });

  it("different: the seal broken (two halves) in red; '1 file is different' in red beside the small broken seal; the two fingerprints, the differing characters in .bad", async () => {
    const { a, files, drop, container } = await setup();
    const tampered = file("in-receipt.png", "sealed receipt byteZ");
    expect(tampered.size).toBe(a.size);
    await drop(tampered);
    const s = seal(container)!;
    expect(s).toHaveAttribute("data-mode", "broken");
    expect(s.querySelectorAll("g.seal-half")).toHaveLength(2);
    expect(s.querySelectorAll("clipPath")).toHaveLength(2);
    expect(screen.getByText(t.verify.seal.broken)).toBeVisible();
    const v = screen.getByTestId("verdict");
    expect(v).toHaveClass("verdict", "broken");
    expect(within(v).getByRole("heading", { level: 2 })).toHaveTextContent("1 file is different");
    // fix wave 15 Dec: the pack's own seal, small and broken, in place of a stock alert icon in a red circle
    expect(v.querySelector("svg.icon")).toBeNull();
    const mark = v.querySelector<SVGSVGElement>(".verdict-mark svg.case-seal")!;
    expect(mark).toHaveAttribute("data-mode", "broken");
    expect(mark).toHaveAttribute("width", "40");
    // "Confirmed" beside a broken seal is ink, never petrol (petrol is only a seal that holds)
    expect(screen.getByTestId("stamp")).toHaveTextContent(t.verify.stamp.ok);
    expect(screen.getByTestId("stamp")).toHaveClass("ink");
    expect(screen.getByTestId("stamp")).not.toHaveClass("ok");
    // the sealed file it was compared with says so (the row above names it as the closest); the other is not checked yet
    const sealedRows = within(screen.getByRole("table", { name: t.verify.sealedFiles })).getAllByRole("row");
    expect(sealedRows.map((r) => r.textContent)).toEqual([
      expect.stringContaining(fmt(t.verify.comparedWith, { names: "in-receipt.png" })),
      expect.stringContaining(t.verify.notCheckedYet),
    ]);
    expect(sealedRows[0]).not.toHaveTextContent(t.verify.notCheckedYet);
    // the row: what it is closest to, then both fingerprints; each character of yours that differs is marked
    const row = within(screen.getByRole("table", { name: t.verify.resultsLabel })).getAllByRole("row")[0];
    expect(row).toHaveTextContent(t.verify.row.different);
    expect(row).toHaveTextContent("The closest sealed file is receipt-1.png.");
    const mine = await sha256Hex(tampered);
    const sealedHash = files[0].sha256;
    const [yours, theirs] = [...row.querySelectorAll(".hash")];
    expect(yours.textContent).toBe(mine);
    expect(theirs.textContent).toBe(sealedHash);
    const bad = [...yours.querySelectorAll(".bad")].map((x) => x.textContent).join("");
    expect(bad).toBe([...mine].filter((c, i) => c !== sealedHash[i]).join(""));
    expect(bad.length).toBeGreaterThan(0);
    expect(theirs.querySelector(".bad")).toBeNull();
    expect(screen.getByRole("button", { name: t.verify.drop.more })).toBeEnabled();
    expect(container.innerHTML).not.toMatch(GREEN);
  });

  it("unconfirmed: no seal that holds, the red alert, and no petrol verdict anywhere", async () => {
    const { a, drop, container } = await setup("failed");
    expect(screen.getByTestId("stamp")).toHaveTextContent(t.verify.stamp.failed);
    expect(screen.getByTestId("stamp")).toHaveClass("flag");
    await drop(a);
    expect(container.querySelector('svg.case-seal[data-mode="holds"]')).toBeNull();
    expect(seal(container)).toHaveAttribute("data-mode", "ink");
    const v = screen.getByTestId("verdict");
    expect(v).toHaveAttribute("data-verdict", "unconfirmed");
    expect(v).toHaveAttribute("role", "alert");
    expect(v).toHaveClass("verdict", "broken");
    expect(v).not.toHaveClass("holds");
    expect(container.querySelector(".holds, .status.sealed")).toBeNull();
    expect(container.innerHTML).not.toContain(SEAL_INK.holds);
    expect(container.innerHTML).not.toMatch(GREEN);
  });

  it("unreadable: ink-2 words with the alert icon, never amber", async () => {
    const { drop, container } = await setup();
    await drop(file("unreadable.png", "whatever"));
    const v = screen.getByTestId("verdict");
    expect(v).toHaveAttribute("data-verdict", "unreadable");
    expect(v).toHaveClass("verdict", "plain");
    expect(v).not.toHaveClass("broken");
    expect(v).not.toHaveClass("holds");
    expect(iconPaths(v)).toEqual([(ICONS.alert[1] as { d: string }).d]);
    expect(screen.getByText(t.verify.row.unreadable)).toBeVisible();
    expect(seal(container)).toHaveAttribute("data-mode", "ink");
    expect(container.innerHTML).not.toMatch(AMBER);
    expect(container.innerHTML).not.toMatch(GREEN);
  });
});
