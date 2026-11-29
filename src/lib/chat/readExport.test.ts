import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readExport } from "./readExport";

describe("readExport", () => {
  it("reads txt", async () => {
    const r = await readExport(new File(["hi"], "chat.txt"));
    expect(r.text).toBe("hi");
  });
  it("reads zip with media", async () => {
    const z = new JSZip();
    z.file("_chat.txt", "hello");
    z.file("00000012-PHOTO.jpg", "x");
    const buf = await z.generateAsync({ type: "uint8array" });
    const r = await readExport(new File([buf as BlobPart], "export.zip"));
    expect(r.text).toBe("hello");
    expect(r.media.map((f) => f.name)).toEqual(["00000012-PHOTO.jpg"]);
  });
  it("rejects oversized text before reading", async () => {
    const f = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.txt");
    await expect(readExport(f)).rejects.toThrow(/5 MB/);
  });
  it("rejects a zip whose text entry inflates past 5 MB", async () => {
    const z = new JSZip();
    z.file("_chat.txt", "a".repeat(6 * 1024 * 1024));
    const buf = await z.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    expect(buf.length).toBeLessThan(1024 * 1024);
    await expect(readExport(new File([buf as BlobPart], "x.zip"))).rejects.toThrow(/5 MB/);
  });
  it("rejects a zip whose media exceeds the uncompressed budget", async () => {
    const z = new JSZip();
    z.file("_chat.txt", "hi");
    z.file("big.mp4", new Uint8Array(61 * 1024 * 1024));
    const buf = await z.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    await expect(readExport(new File([buf as BlobPart], "x.zip"))).rejects.toThrow(/60 MB/);
  });
  it("rejects too many entries and types media by extension", async () => {
    const z = new JSZip();
    z.file("_chat.txt", "hi");
    for (let i = 0; i < 200; i++) z.file(`f${i}.jpg`, "x");
    const buf = await z.generateAsync({ type: "uint8array" });
    await expect(readExport(new File([buf as BlobPart], "x.zip"))).rejects.toThrow(/too many/);
    const z2 = new JSZip();
    z2.file("_chat.txt", "hi");
    z2.file("a.jpg", "x");
    const r = await readExport(new File([(await z2.generateAsync({ type: "uint8array" })) as BlobPart], "y.zip"));
    expect(r.media[0].type).toBe("image/jpeg");
  });
});
