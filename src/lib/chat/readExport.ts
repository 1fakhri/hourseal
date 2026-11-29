import JSZip from "jszip";

export const MAX_ZIP_BYTES = 50 * 1024 * 1024;
export const MAX_TEXT_BYTES = 5 * 1024 * 1024;

export async function readExport(file: File): Promise<{ text: string; media: File[] }> {
  const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
  if (isZip) {
    if (file.size > MAX_ZIP_BYTES) throw new Error("This zip is larger than 50 MB. Export the chat without media, or upload the .txt file.");
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files).filter((e) => !e.dir && !e.name.startsWith("__MACOSX/"));
    const txt = entries.find((e) => /\.txt$/i.test(e.name));
    if (!txt) throw new Error("No .txt chat file found inside the zip.");
    const text = await txt.async("string");
    if (new TextEncoder().encode(text).length > MAX_TEXT_BYTES) throw new Error("The chat text is larger than 5 MB.");
    const media: File[] = [];
    for (const e of entries) {
      if (e === txt) continue;
      const blob = await e.async("blob");
      media.push(new File([blob], e.name.split("/").pop()!));
    }
    return { text, media };
  }
  if (file.size > MAX_TEXT_BYTES) throw new Error("This text file is larger than 5 MB. Please upload a smaller chat export.");
  return { text: await file.text(), media: [] };
}
