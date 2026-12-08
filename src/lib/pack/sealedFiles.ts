// "Download the sealed files": one zip of a pack's originals as they were sealed, for checking them on the
// verify page or sending them on. Each file goes in under its own name with exactly the bytes whose SHA-256 is in
// the manifest (re-hashed here before zipping). Nothing else goes in: no fields, no PDF, no notes.
import JSZip from "jszip";
import { sha256Hex } from "@/lib/evidence/hash";
import type { LocalFile } from "@/lib/store/db";
import type { Manifest } from "./manifest";

export class SealedFilesError extends Error {}

export const sealedZipName = (version: number) => `hourseal-sealed-files-v${version}.zip`;

type SealedFile = Pick<LocalFile, "id" | "kind" | "sha256" | "size" | "blob">;

/**
 * The pack's sealed files still on this device, in the pack's order. Null when any of them is gone, has no bytes
 * any more, or is not the file that was sealed (its fingerprint is not in the manifest).
 */
export function sealedOriginals<F extends SealedFile>(pack: { fileIds: string[]; manifest: Pick<Manifest, "files"> }, files: F[]): F[] | null {
  const out: F[] = [];
  for (const id of pack.fileIds) {
    const f = files.find((x) => x.id === id);
    if (!f || !(f.blob instanceof Blob)) return null;
    if (!pack.manifest.files.some((m) => m.sha256 === f.sha256 && m.kind === f.kind && m.size === f.size)) return null;
    out.push(f);
  }
  return out.length ? out : null;
}

/** A plain file name: no folders, no control characters. */
function baseName(name: string): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return base && base !== "." && base !== ".." ? base : "file";
}

/** "name.ext" -> "name (2).ext" for the second file with the same name (case-insensitive). */
function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    let candidate = n;
    const dot = n.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ""];
    for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${stem} (${i})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** The zip. Throws SealedFilesError when a file's bytes no longer hash to its sealed fingerprint. */
export async function buildSealedZip(files: Array<Pick<LocalFile, "name" | "sha256" | "blob" | "addedAt">>): Promise<Blob> {
  const zip = new JSZip();
  const names = uniqueNames(files.map((f) => baseName(f.name)));
  for (const [i, f] of files.entries()) {
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    if ((await sha256Hex(bytes)) !== f.sha256) throw new SealedFilesError("a sealed file changed on this device");
    const date = new Date(f.addedAt);
    zip.file(names[i], bytes, { binary: true, ...(Number.isNaN(date.getTime()) ? {} : { date }) });
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 }, mimeType: "application/zip" });
}
