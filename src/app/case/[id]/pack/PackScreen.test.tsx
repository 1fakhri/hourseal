import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CaseData, PackRecord } from "@/lib/case/data";
import { sha256Hex } from "@/lib/evidence/hash";
import type { LocalCase, LocalFile } from "@/lib/store/db";
import { Certificate, tsaShort } from "./PackScreen";

const c: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: true, status: "sealed" };

async function file(id: string, text: string): Promise<LocalFile> {
  const bytes = new TextEncoder().encode(text);
  return { id, name: `${id}.txt`, kind: "chat_export", mime: "text/plain", size: bytes.length, sha256: await sha256Hex(bytes), blob: new Blob([bytes]), addedAt: "2026-12-07T08:01:00.000Z" } as LocalFile;
}

function packOf(files: LocalFile[]): PackRecord {
  return {
    version: 1,
    packId: "p1",
    slug: "slug-1",
    tsa: "DigiCert SHA256 RSA4096 Timestamp Responder 2026 1",
    tsaTime: "2026-12-07T08:05:00.000Z",
    tsr: "",
    sha256: "a".repeat(64),
    manifest: { files: files.map((f, i) => ({ kind: f.kind, mime: f.mime, name: `chat-${i + 1}.txt`, sha256: f.sha256, size: f.size })) } as never,
    fieldsSalt: "",
    fileIds: files.map((f) => f.id),
    fields: [],
    rendered: { letters: [], forms: [], deadlines: [] } as never,
    sealedAt: "2026-12-07T08:05:00.000Z",
  };
}

const dataOf = (files: LocalFile[], packs: PackRecord[]): CaseData => ({ files, receipts: [], packs }) as unknown as CaseData;

// V3 Task 7 (sealed.html, color/c/sealed-1440.png): the sealed page leads with when it was sealed and the call, and the
// "Your seal" panel holds the seal pressed from the hash in petrol (a seal that holds), the fingerprint, the timestamp
// and the verify link with its two actions
describe("Certificate: the v3 sealed page", () => {
  it("India: the sealed label, the H1 and the call row", async () => {
    const a = await file("f1", "chat");
    render(<Certificate c={c} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your evidence is sealed. If you haven't yet, call 1930 now.");
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/Now call 1930/);
    // 08:05 UTC is 1:35 PM in India (the case's zone)
    expect(screen.getByTestId("pack-local-time")).toHaveTextContent(/^Sealed \d{1,2}:\d{2} (AM|PM) IST, \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(screen.getByTestId("pack-local-time")).toHaveTextContent("Sealed 1:35 PM IST, 7 Dec 2026");
    expect(screen.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  });

  // the video's App finding 3: the home says call 1930 first, so the sealed page never says "Now call" as if it were new;
  // a call the case recorded is said, then the next step
  it("India, the call recorded: the H1 says sealed, the lead says the call is done and gives the letter and the portal", async () => {
    const a = await file("f1", "chat");
    const { container } = render(<Certificate c={{ ...c, calledAt: "2026-12-07T08:03:00.000Z" }} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your evidence is sealed");
    expect(container.querySelector(".app-lead")!.textContent).toBe(
      "You've called 1930. Now send the letter to your bank and register on cybercrime.gov.in, with this PDF attached.",
    );
    expect(screen.queryByRole("link", { name: "Call 1930" })).toBeNull();
  });

  // V3 final fix F3: the sealed page's Call 1930 on a sample case says it is a sample; the link still dials
  it("a sample case: the call row says plainly it is a sample; a real case does not", async () => {
    const a = await file("f1", "chat");
    const { container, unmount } = render(<Certificate c={{ ...c, status: "report" }} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(container.querySelector(".sample-call")!.textContent).toBe("This is a sample case. In a real case you would call 1930 now.");
    expect(screen.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
    unmount();
    const real = render(<Certificate c={{ ...c, isDemo: false, status: "report" }} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(real.container.querySelector(".sample-call")).toBeNull();
  });

  it("an Indonesia sample case: the IASC row says it is a sample", async () => {
    const a = await file("f1", "chat");
    const id: LocalCase = { ...c, country: "id", tz: "Asia/Jakarta", status: "report" };
    const { container } = render(<Certificate c={id} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(container.querySelector(".sample-call")!.textContent).toBe("This is a sample case. In a real case you would report to IASC now.");
  });

  it("Indonesia: the H1 names IASC", async () => {
    const a = await file("f1", "chat");
    const id: LocalCase = { ...c, country: "id", tz: "Asia/Jakarta" };
    render(<Certificate c={id} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your evidence is sealed. Now report to IASC.");
  });

  it("Your seal: the case seal in petrol, the fingerprint, the timestamp and the verify link's two actions", async () => {
    const a = await file("f1", "chat");
    render(<Certificate c={c} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    const aside = screen.getByTestId("seal-aside");
    expect(within(aside).getByRole("heading", { level: 2 })).toHaveTextContent(/^Your seal\s*Version 1$/);
    const seal = aside.querySelector('svg[viewBox="-52 -52 104 104"]');
    expect(seal).not.toBeNull();
    expect(seal!.querySelector(".seal-edge")).toHaveAttribute("fill", "#0c5563");
    expect(within(aside).getByText("Each mark is one character of the fingerprint below.")).toBeInTheDocument();
    expect(within(aside).getByText("a".repeat(64))).toHaveClass("hash");
    expect(within(aside).getByText(/^Signed by DigiCert at 1:35 PM IST$/)).toBeInTheDocument();
    expect(within(aside).getByTestId("pack-tsa-time")).toHaveTextContent("7 Dec 2026, 08:05:00 UTC");
    expect(within(aside).getByRole("button", { name: "Copy the link" })).toBeInTheDocument();
    expect(within(aside).getByRole("link", { name: /^Send on WhatsApp/ })).toHaveAttribute("href", expect.stringMatching(/^https:\/\/wa\.me\/\?text=/));
  });
});

describe("Certificate: the verify link (U4 item 10)", () => {
  it("shows the whole verify URL in mono, wrapping, with a copy button under it that copies exactly it", async () => {
    const a = await file("f1", "chat");
    render(<Certificate c={c} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    const link = screen.getByTestId("pack-verify-link");
    expect(link).toHaveTextContent(/^https:\/\/hourseal\.vercel\.app\/verify\/slug-1$/);
    expect(link).not.toHaveTextContent("…");
    expect(link.className).toMatch(/\bmono\b/);
    // the wrap rule that wins over .mono (U4 fix round 1); e2e verifyLinkFits checks what actually shows
    expect(link.className).toMatch(/\bwrap-any\b/);
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: "Copy the link" }));
    expect(write).toHaveBeenCalledWith("https://hourseal.vercel.app/verify/slug-1");
  });
});

describe("Certificate: the sealed files", () => {
  afterEach(() => vi.restoreAllMocks());

  it("offers the sealed files while this device holds every one", async () => {
    const a = await file("f1", "chat");
    render(<Certificate c={c} data={dataOf([a], [packOf([a])])} pack={packOf([a])} />);
    expect(screen.getByRole("button", { name: /Download the sealed files/ })).toBeInTheDocument();
    expect(screen.queryByText(/aren't on this phone any more/)).not.toBeInTheDocument();
  });

  it("originals gone: no download button, and one line that says why", async () => {
    const a = await file("f1", "chat");
    const b = await file("f2", "receipt");
    const pack = packOf([a, b]);
    render(<Certificate c={c} data={dataOf([a], [pack])} pack={pack} />);
    expect(screen.queryByRole("button", { name: /Download the sealed files/ })).not.toBeInTheDocument();
    expect(screen.getByText("The sealed files aren't on this phone any more, so you can't download them here. The PDF and the verify link still work.")).toBeInTheDocument();
  });

  it("a stored file that no longer matches its seal: says so, and does not ask to try again", async () => {
    const a = await file("f1", "chat");
    const pack = packOf([a]);
    // the bytes changed on this device after sealing, while the record still carries the sealed fingerprint
    const changed = { ...a, blob: new Blob([new TextEncoder().encode("CHAT")]) };
    render(<Certificate c={c} data={dataOf([changed], [pack])} pack={pack} />);
    await userEvent.click(screen.getByRole("button", { name: /Download the sealed files/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A file on this phone changed since it was sealed, so it can't go in the download. The PDF and the verify link still work.");
    expect(alert).not.toHaveTextContent(/try again/i);
  });
});

describe("tsaShort (moved from EvidenceRail.test.tsx)", () => {
  it("names the authority in one word", () => {
    expect(tsaShort("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1")).toBe("DigiCert");
    expect(tsaShort("FreeTSA.org TSA")).toBe("FreeTSA");
  });
});
