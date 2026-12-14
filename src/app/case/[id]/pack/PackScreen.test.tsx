import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
