// What a later pack version adds over the one it replaces (UI gate 2, m10), from the two manifests alone: the files
// whose bytes are new, and whether the report's fields changed (their hash).
import type { Manifest } from "./manifest";

export type PackChanges = { files: string[]; report: boolean };

export function packChanges(prev: Pick<Manifest, "files" | "fieldsSha256">, cur: Pick<Manifest, "files" | "fieldsSha256">): PackChanges {
  const had = new Set(prev.files.map((f) => f.sha256));
  return { files: cur.files.filter((f) => !had.has(f.sha256)).map((f) => f.name), report: prev.fieldsSha256 !== cur.fieldsSha256 };
}
