// Pure helpers for the public verify page: compare a dropped file's fingerprint with the sealed files.
import { normMime, type ManifestFile } from "@/lib/pack/manifest";

export type Verdict =
  | { status: "unchanged"; label: string }
  | { status: "different"; closest: ManifestFile | null; why: "same size" | "same type" | null };

/** A sha256 equal to ANY sealed file is a match; otherwise the closest sealed file by size, then by type. */
export function judgeFile(file: { sha256: string; size: number; type: string }, sealed: readonly ManifestFile[]): Verdict {
  const hit = sealed.find((f) => f.sha256 === file.sha256);
  if (hit) return { status: "unchanged", label: hit.name };
  const bySize = sealed.find((f) => f.size === file.size);
  if (bySize) return { status: "different", closest: bySize, why: "same size" };
  const mime = normMime(file.type);
  const byType = mime === "application/octet-stream" ? undefined : sealed.find((f) => f.mime === mime);
  return byType ? { status: "different", closest: byType, why: "same type" } : { status: "different", closest: null, why: null };
}

/** "29 Nov 2026, 14:03:07 UTC": the same text on the server and in the browser. */
export function formatUtc(iso: string | Date): string {
  const s = new Date(iso).toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${s} UTC`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const SLUG_RE = /^[A-Za-z0-9_-]{22,}$/;
