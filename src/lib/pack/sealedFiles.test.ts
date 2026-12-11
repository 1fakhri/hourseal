import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { sha256Hex } from "@/lib/evidence/hash";
import type { LocalFile } from "@/lib/store/db";
import { buildManifest } from "./manifest";
import { buildSealedZip, SealedFilesError, sealedOriginals, sealedZipName } from "./sealedFiles";

const CASE = "11111111-2222-4333-8444-555555555555";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

async function localFile(kind: LocalFile["kind"], name: string, mime: string, bytes: Uint8Array, addedAt: string, id = `f-${name}`): Promise<LocalFile> {
  return { id, caseId: CASE, kind, name, mime, size: bytes.byteLength, sha256: await sha256Hex(bytes), blob: new Blob([bytes.slice()], { type: mime }), addedAt };
}

async function sealed(files: LocalFile[]) {
  const { manifest } = await buildManifest({ caseId: CASE, version: 1, prevPackId: null, files, fields: [], playbookId: "in", sealedAtClient: "2026-12-08T10:00:00.000Z" });
  return { manifest, fileIds: files.map((f) => f.id) };
}

async function unzip(blob: Blob): Promise<Map<string, Uint8Array>> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const out = new Map<string, Uint8Array>();
  for (const f of Object.values(zip.files)) if (!f.dir) out.set(f.name, await f.async("uint8array"));
  return out;
}

describe("sealed files download", () => {
  it("names the zip after the pack version", () => {
    expect(sealedZipName(1)).toBe("hourseal-sealed-files-v1.zip");
    expect(sealedZipName(3)).toBe("hourseal-sealed-files-v3.zip");
  });

  it("the zip holds each sealed file under the neutral name the pack page shows (\"Stored as\"), with exactly the sealed bytes, and nothing else (U10 item 3)", async () => {
    const chatBytes = new TextEncoder().encode("20/11/2026, 21:38 - Meera Iyer: hello");
    const files = [
      await localFile("chat_export", "WhatsApp Chat with Rohan Verma.txt", "text/plain", chatBytes, "2026-12-08T09:00:00.000Z"),
      await localFile("receipt", "in-receipt.png", "image/png", PNG, "2026-12-08T09:00:01.000Z"),
    ];
    const pack = await sealed(files);
    const originals = sealedOriginals(pack, files);
    expect(originals?.map((f) => f.name)).toEqual(["WhatsApp Chat with Rohan Verma.txt", "in-receipt.png"]);
    const entries = await unzip(await buildSealedZip(originals!, pack.manifest));
    // the names the pack page, the PDF and the verify page give these files: the manifest's labels
    const stored = originals!.map((f) => pack.manifest.files.find((m) => m.sha256 === f.sha256 && m.kind === f.kind)!.name);
    expect(stored).toEqual(["chat-export-1.txt", "receipt-1.png"]);
    expect([...entries.keys()].sort()).toEqual([...stored].sort());
    // the device's own names (a chat title carries the contact's name) never go in
    expect([...entries.keys()].join(" ")).not.toMatch(/Rohan|WhatsApp|in-receipt/);
    // the bytes inside hash to the manifest's fingerprints, each under its own label
    for (const m of pack.manifest.files) expect(await sha256Hex(entries.get(m.name)!)).toBe(m.sha256);
    expect(entries.get("receipt-1.png")).toEqual(PNG);
  });

  it("two receipts: each under its own label, never the device's shared name", async () => {
    const other = new Uint8Array([...PNG, 9]);
    const files = [
      await localFile("receipt", "Screenshot.png", "image/png", PNG, "2026-12-08T09:00:01.000Z", "a"),
      await localFile("receipt", "Screenshot.png", "image/png", other, "2026-12-08T09:00:02.000Z", "b"),
    ];
    const pack = await sealed(files);
    const entries = await unzip(await buildSealedZip(sealedOriginals(pack, files)!, pack.manifest));
    expect([...entries.keys()].sort()).toEqual(["receipt-1.png", "receipt-2.png"]);
    expect(entries.get("receipt-1.png")).toEqual(PNG);
    expect(entries.get("receipt-2.png")).toEqual(other);
  });

  it("the same bytes added twice: each copy gets its own label", async () => {
    const files = [
      await localFile("receipt", "a.png", "image/png", PNG, "2026-12-08T09:00:01.000Z", "a"),
      await localFile("receipt", "b.png", "image/png", PNG, "2026-12-08T09:00:02.000Z", "b"),
    ];
    const pack = await sealed(files);
    const entries = await unzip(await buildSealedZip(files, pack.manifest));
    expect([...entries.keys()].sort()).toEqual(["receipt-1.png", "receipt-2.png"]);
  });

  it("refuses a file the manifest does not list", async () => {
    const a = await localFile("receipt", "r.png", "image/png", PNG, "2026-12-08T09:00:01.000Z");
    const b = await localFile("receipt", "s.png", "image/png", new Uint8Array([...PNG, 7]), "2026-12-08T09:00:02.000Z");
    const pack = await sealed([a]);
    await expect(buildSealedZip([a, b], pack.manifest)).rejects.toBeInstanceOf(SealedFilesError);
  });

  it("no originals when a sealed file is no longer on this device, or is not the file that was sealed", async () => {
    const a = await localFile("chat_export", "chat.txt", "text/plain", new TextEncoder().encode("chat"), "2026-12-08T09:00:00.000Z");
    const b = await localFile("receipt", "r.png", "image/png", PNG, "2026-12-08T09:00:01.000Z");
    const pack = await sealed([a, b]);
    expect(sealedOriginals(pack, [a])).toBeNull(); // removed after sealing
    const swapped = await localFile("receipt", "r.png", "image/png", new Uint8Array([1, 2, 3]), "2026-12-08T09:00:01.000Z", b.id);
    expect(sealedOriginals(pack, [a, swapped])).toBeNull(); // same id, other bytes
    expect(sealedOriginals(pack, [a, { ...b, blob: undefined as unknown as Blob }])).toBeNull(); // bytes gone
  });

  it("refuses to zip a file whose bytes no longer match its fingerprint", async () => {
    const b = await localFile("receipt", "r.png", "image/png", PNG, "2026-12-08T09:00:01.000Z");
    const changed = { ...b, blob: new Blob([new Uint8Array([...PNG.slice(0, -1), 0])], { type: "image/png" }) };
    await expect(buildSealedZip([changed], (await sealed([b])).manifest)).rejects.toBeInstanceOf(SealedFilesError);
  });
});
