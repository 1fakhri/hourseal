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
    const r = await readExport(new File([buf], "export.zip"));
    expect(r.text).toBe("hello");
    expect(r.media.map((f) => f.name)).toEqual(["00000012-PHOTO.jpg"]);
  });
  it("rejects oversized text before reading", async () => {
    const f = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.txt");
    await expect(readExport(f)).rejects.toThrow(/5 MB/);
  });
});
