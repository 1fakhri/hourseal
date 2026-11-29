// Turns the public RPC row into what the verify page renders, or null when the row is unusable
// (so the page shows its designed "can't find" state instead of failing with a 500).
import { ManifestSchema, type Manifest } from "@/lib/pack/manifest";

export type PublicPack = {
  version: number;
  manifest: Manifest;
  manifestSha256: string;
  tsr: string;
  tsa: string;
  tsaTime: string;
};

export function toPublicPack(row: unknown): PublicPack | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const manifest = ManifestSchema.safeParse(r.manifest);
  if (!manifest.success) return null;
  if (typeof r.tsr !== "string" || typeof r.manifest_sha256 !== "string") return null;
  if (typeof r.version !== "number" || !Number.isInteger(r.version)) return null;
  if (typeof r.tsa_time !== "string" && !(r.tsa_time instanceof Date)) return null;
  const t = new Date(r.tsa_time);
  if (Number.isNaN(t.getTime())) return null;
  return {
    version: r.version,
    manifest: manifest.data,
    manifestSha256: r.manifest_sha256,
    tsr: r.tsr,
    tsa: typeof r.tsa === "string" ? r.tsa : "",
    tsaTime: t.toISOString(),
  };
}
