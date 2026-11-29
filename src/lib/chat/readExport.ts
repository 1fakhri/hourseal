import JSZip from "jszip";

export const MAX_ZIP_BYTES = 50 * 1024 * 1024;
export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 200;

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  heic: "image/heic", mp4: "video/mp4", mov: "video/quicktime", "3gp": "video/3gpp",
  opus: "audio/ogg", ogg: "audio/ogg", m4a: "audio/mp4", mp3: "audio/mpeg", aac: "audio/aac",
  pdf: "application/pdf", vcf: "text/vcard",
};
const mimeOf = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

type Budget = { used: number };
type Stream = {
  on(ev: "data", cb: (c: Uint8Array) => void): Stream;
  on(ev: "error", cb: (e: unknown) => void): Stream;
  on(ev: "end", cb: () => void): Stream;
  pause(): Stream;
  resume(): Stream;
};

// Inflate one entry, counting bytes as they stream; stop inflating as soon as a cap is exceeded.
function readCapped(entry: JSZip.JSZipObject, budget: Budget, entryCap: number, entryMsg: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    // internalStream exists at runtime but is missing from @types
    const stream = (entry as unknown as { internalStream(t: "uint8array"): Stream }).internalStream("uint8array");
    stream
      .on("data", (chunk: Uint8Array) => {
        size += chunk.length;
        budget.used += chunk.length;
        if (size > entryCap) {
          stream.pause();
          reject(new Error(entryMsg));
        } else if (budget.used > MAX_TOTAL_UNCOMPRESSED_BYTES) {
          stream.pause();
          reject(new Error("The zip expands to more than 60 MB. Export the chat without media, or upload the .txt file."));
        } else chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", () => {
        const out = new Uint8Array(size);
        let o = 0;
        for (const c of chunks) { out.set(c, o); o += c.length; }
        resolve(out);
      })
      .resume();
  });
}

export async function readExport(file: File): Promise<{ text: string; media: File[] }> {
  const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
  if (isZip) {
    if (file.size > MAX_ZIP_BYTES) throw new Error("This zip is larger than 50 MB. Export the chat without media, or upload the .txt file.");
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files).filter((e) => !e.dir && !e.name.startsWith("__MACOSX/"));
    if (entries.length > MAX_ZIP_ENTRIES) throw new Error("This zip has too many files (limit 200). Export the chat without media, or upload the .txt file.");
    const txt = entries.find((e) => /\.txt$/i.test(e.name));
    if (!txt) throw new Error("No .txt chat file found inside the zip.");
    const budget: Budget = { used: 0 };
    const bytes = await readCapped(txt, budget, MAX_TEXT_BYTES, "The chat text is larger than 5 MB.");
    const text = new TextDecoder().decode(bytes);
    const media: File[] = [];
    for (const e of entries) {
      if (e === txt) continue;
      const data = await readCapped(e, budget, Infinity, "");
      const name = e.name.split("/").pop()!;
      media.push(new File([data as BlobPart], name, { type: mimeOf(name) }));
    }
    return { text, media };
  }
  if (file.size > MAX_TEXT_BYTES) throw new Error("This text file is larger than 5 MB. Please upload a smaller chat export.");
  return { text: await file.text(), media: [] };
}
