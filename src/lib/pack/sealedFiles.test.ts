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

  it("the zip holds each sealed file under its original name, with exactly the sealed bytes, and nothing else", async () => {
    const chatBytes = new TextEncoder().encode("20/11/2026, 21:38 - Meera Iyer: hello");
    const files = [
      await localFile("chat_export", "WhatsApp Chat with Rohan Verma.txt", "text/plain", chatBytes, "2026-12-08T09:00:00.000Z"),
      await localFile("receipt", "in-receipt.png", "image/png", PNG, "2026-12-08T09:00:01.000Z"),
    ];
    const pack = await sealed(files);
    const originals = sealedOriginals(pack, files);
    expect(originals?.map((f) => f.name)).toEqual(["WhatsApp Chat with Rohan Verma.txt", "in-receipt.png"]);
    const entries = await unzip(await buildSealedZip(originals!));
    expect([...entries.keys()].sort()).toEqual(["WhatsApp Chat with Rohan Verma.txt", "in-receipt.png"]);
    // the bytes inside hash to the manifest's fingerprints
    const sealedHashes = pack.manifest.files.map((f) => f.sha256).sort();
    const zipped = await Promise.all([...entries.values()].map((b) => sha256Hex(b)));
    expect(zipped.sort()).toEqual(sealedHashes);
    expect(entries.get("in-receipt.png")).toEqual(PNG);
  });

  it("two files with the same name both go in, the second renamed", async () => {
    const other = new Uint8Array([...PNG, 9]);
    const files = [
      await localFile("receipt", "Screenshot.png", "image/png", PNG, "2026-12-08T09:00:01.000Z", "a"),
      await localFile("receipt", "Screenshot.png", "image/png", other, "2026-12-08T09:00:02.000Z", "b"),
    ];
    const entries = await unzip(await buildSealedZip(sealedOriginals(await sealed(files), files)!));
    expect([...entries.keys()].sort()).toEqual(["Screenshot (2).png", "Screenshot.png"]);
  });

  it("a name never carries a folder path", async () => {
    const files = [await localFile("receipt", "../../evil/receipt.png", "image/png", PNG, "2026-12-08T09:00:01.000Z")];
    const entries = await unzip(await buildSealedZip(files));
    expect([...entries.keys()]).toEqual(["receipt.png"]);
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
    await expect(buildSealedZip([changed])).rejects.toBeInstanceOf(SealedFilesError);
  });
});
