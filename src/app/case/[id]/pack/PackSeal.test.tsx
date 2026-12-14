// V3 Task 7 fix round 1: the sealed page's document sheets say their heading once, and the seal is whole before the
// sealed page takes over from the sealing page (the press is the seal's moment: a fast timestamp never cuts it short).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { CaseData, PackRecord } from "@/lib/case/data";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";
import { SEAL_CIRCLE } from "@/lib/seal/shape";

const rendered = {
  id: "in",
  channelName: "1930",
  callCard: { number: "1930", lines: [{ text: "Hello, I want to report a cyber fraud.", missing: false }] },
  forms: [
    {
      id: "ncrp",
      title: "National Cyber Crime Reporting Portal (cybercrime.gov.in)",
      steps: [{ n: 1, title: "Step 1: Complaint details", fields: [{ label: "Amount lost", value: "49999" }] }],
    },
  ],
  letters: [
    {
      id: "bank-letter",
      title: "Complaint letter to your bank (send within 3 working days)",
      text: "Date: 7 Dec 2026\n\nTo,\nThe Branch Manager",
      missing: false,
      needs: [],
      lang: "en",
    },
  ],
  deadlines: [],
  uploadLimitBytes: 0,
  verifyNote: "",
} as unknown as RenderedPlaybook;

vi.mock("@/lib/pack/manifest", async (orig) => ({
  ...(await orig<typeof import("@/lib/pack/manifest")>()),
  buildManifest: vi.fn(async () => ({ manifest: { files: [], version: 1, prevPackId: null }, sha256: "b".repeat(64), fieldsSalt: "AAAAAAAAAAAAAAAAAAAAAA" })),
}));
// the timestamp authority answers at once
vi.mock("@/lib/supabase/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/supabase/api")>()),
  postApi: vi.fn(async () =>
    new Response(JSON.stringify({ slug: "slug-1", tsa: "DigiCert", tsaTime: "2026-12-07T08:05:00.000Z", tsr: "", version: 1, packId: "p1" }), { status: 200 }),
  ),
}));
vi.mock("@/lib/store/db", async (orig) => ({ ...(await orig<typeof import("@/lib/store/db")>()), saveJson: vi.fn(async () => {}) }));
vi.mock("@/lib/playbooks/render", async (orig) => ({ ...(await orig<typeof import("@/lib/playbooks/render")>()), renderPlaybook: vi.fn(() => rendered) }));

const { Certificate, Loaded } = await import("./PackScreen");

const c: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: true, status: "sealed" };
const pack = {
  version: 1,
  packId: "p1",
  slug: "slug-1",
  tsa: "DigiCert",
  tsaTime: "2026-12-07T08:05:00.000Z",
  tsr: "",
  sha256: "a".repeat(64),
  manifest: { files: [] },
  fieldsSalt: "",
  fileIds: [],
  fields: [],
  rendered,
  sealedAt: "2026-12-07T08:05:00.000Z",
} as unknown as PackRecord;

function reducedMotion(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: on && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  });
}

describe("Certificate: each sheet says its heading once", () => {
  it("Bank letter, Call script and Police form: the running head, not repeated in the body", () => {
    render(<Certificate c={c} data={{ files: [], receipts: [], packs: [pack], fields: [] } as unknown as CaseData} pack={pack} />);
    const sheets = screen.getAllByRole("tabpanel", { hidden: true });
    const heads: Record<string, string> = {
      "doc-bank-letter": "Complaint letter to your bank",
      "doc-script": "Say this to the 1930 operator",
      "doc-form": "National Cyber Crime Reporting Portal",
    };
    expect(sheets.map((s) => s.id)).toEqual(Object.keys(heads));
    for (const sheet of sheets) {
      const head = heads[sheet.id];
      expect(sheet.querySelector(".a4-head")).toHaveTextContent(head);
      expect(sheet.textContent!.split(head).length - 1, `${sheet.id} says "${head}" once`).toBe(1);
    }
  });
});

describe("sealing to sealed: the seal is whole before the sealed page", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    reducedMotion(false);
  });
  const sealing = { ...c, status: "report" as const };
  const data = { files: [], receipts: [], packs: [], fields: [] } as unknown as CaseData;
  const sealedH1 = () => screen.queryByRole("heading", { level: 1, name: "Your evidence is sealed. Now call 1930." });
  const pressed = () => document.querySelectorAll('.sealing-seal line[opacity="1"]').length;

  it("a timestamp that answers at once: all 64 marks and the pressed edge show, then the sealed page", async () => {
    reducedMotion(false);
    render(<Loaded c={sealing} update={async () => {}} initial={data} />);
    let whole: number | undefined;
    let t = 0;
    for (; t < 5000 && !sealedH1(); t += 20) {
      await act(() => vi.advanceTimersByTimeAsync(20));
      // whole: every mark pressed, and the edge is the pressed outline (its morph from the circle is CSS, 200 ms)
      const edge = document.querySelector(".sealing-seal .seal-edge")?.getAttribute("d");
      if (whole === undefined && pressed() === 64 && edge && edge !== SEAL_CIRCLE) whole = t;
      if (!sealedH1()) expect(document.querySelector(".sealing-seal")).not.toBeNull();
    }
    expect(sealedH1(), "the sealed page came").not.toBeNull();
    expect(whole, "the seal was whole on the sealing page").toBeDefined();
    // the edge morphs over 200 ms, then the whole seal holds a moment
    expect(t - whole!).toBeGreaterThanOrEqual(200);
  });

  it("reduced motion: no wait, the sealed page as soon as the seal is made", async () => {
    reducedMotion(true);
    render(<Loaded c={sealing} update={async () => {}} initial={data} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(sealedH1()).not.toBeNull();
  });
});
