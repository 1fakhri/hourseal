// "Download the sealed files": one zip of a pack's originals as they were sealed, for checking them on the
// verify page or sending them on. Each file goes in under its neutral manifest name with exactly the bytes whose
// SHA-256 is in the manifest (re-hashed here before zipping). Nothing else goes in: no fields, no PDF, no notes.
import JSZip from "jszip";
import { sha256Hex } from "@/lib/evidence/hash";
import type { LocalFile } from "@/lib/store/db";
import type { Manifest, ManifestFile } from "./manifest";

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

/**
 * The zip. Each file goes in under the neutral name the manifest gives it ("receipt-1.png"), the name the pack page
 * ("Stored as"), the PDF and the verify page show, never the device's own name (a chat export's name carries the
 * contact's: U10 item 3). Throws SealedFilesError when a file is not in the manifest, or its bytes no longer hash to
 * its sealed fingerprint.
 */
export async function buildSealedZip(files: Array<Pick<LocalFile, "kind" | "sha256" | "blob" | "addedAt">>, manifest: Pick<Manifest, "files">): Promise<Blob> {
  const zip = new JSZip();
  const used = new Set<ManifestFile>();
  for (const f of files) {
    // the same lookup as the pack page's "Stored as"; a second copy of the same bytes takes the next label
    const m = manifest.files.find((x) => x.sha256 === f.sha256 && x.kind === f.kind && !used.has(x));
    if (!m) throw new SealedFilesError("a file is not in the sealed manifest");
    used.add(m);
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    if ((await sha256Hex(bytes)) !== f.sha256) throw new SealedFilesError("a sealed file changed on this device");
    const date = new Date(f.addedAt);
    zip.file(m.name, bytes, { binary: true, ...(Number.isNaN(date.getTime()) ? {} : { date }) });
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 }, mimeType: "application/zip" });
}
