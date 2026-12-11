// What a later pack version adds over the one it replaces (UI gate 2, m10), from the two versions as the device stores
// them: the files whose bytes are new, and whether the report changed. The report is compared by what the user can
// change, the confirmed answers fieldsSha256 commits (id, key, value), never by the hash itself: each version is sealed
// with a fresh salt, so the hashes always differ (final review, Minor 2). A version stored without its fields is never
// claimed changed: the answers stay on the device, never on the server, so there is nothing else to compare.
import type { ReviewField } from "@/lib/review/buildFields";
import { confirmedFields, type Manifest } from "./manifest";

export type PackChanges = { files: string[]; report: boolean };
type Version = { manifest: Pick<Manifest, "files">; fields?: ReviewField[] };

const answers = (fields: ReviewField[]) => JSON.stringify(confirmedFields(fields));

export function packChanges(prev: Version, cur: Version): PackChanges {
  const had = new Set(prev.manifest.files.map((f) => f.sha256));
  const report = Array.isArray(prev.fields) && Array.isArray(cur.fields) && answers(prev.fields) !== answers(cur.fields);
  return { files: cur.manifest.files.filter((f) => !had.has(f.sha256)).map((f) => f.name), report };
}
