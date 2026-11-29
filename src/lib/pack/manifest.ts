// The evidence-pack manifest: what gets time-stamped. Hashes, sizes and kinds only: no field values,
// no names, no numbers. It is public (anyone with the verify link reads it), so file names are
// replaced with neutral labels ("receipt-1.png"): WhatsApp export names carry the contact's name.
// MIME types are limited to an allowlist. fieldsSha256 is salted (the salt stays on the device).
//
// Canonical form (what is hashed and what the TSA token's imprint covers): JSON with object keys
// sorted by UTF-16 code units at every depth, no whitespace, UTF-8, integers only. For the value
// types used here (strings, safe integers, booleans, null, arrays, objects) this is the RFC 8785
// (JCS) serialization, since JCS defines strings and numbers by ECMAScript JSON.stringify.
import { z } from "zod";
import type { LocalFile } from "@/lib/store/db";
import { sha256Hex } from "@/lib/evidence/hash";
import type { ReviewField } from "@/lib/review/buildFields";

export class ManifestError extends Error {}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new ManifestError("canonical JSON carries safe integers only");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [, v] of entries) if (v === undefined) throw new ManifestError("undefined is not JSON");
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  throw new ManifestError(`not canonical JSON: ${typeof value}`);
}

export const canonicalBytes = (value: unknown): Uint8Array => new TextEncoder().encode(canonicalJson(value));

const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KIND_LABEL = { chat_export: "chat-export", receipt: "receipt", screenshot: "screenshot" } as const;
const LABEL_RE = /^(chat-export|receipt|screenshot)-([1-9]\d{0,3})(\.[a-z0-9]{1,5})?$/;
// The only MIME types stored in the (public) manifest; anything else is application/octet-stream.
const EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "text/plain": "txt",
  "application/zip": "zip",
} as const;
type AllowedMime = keyof typeof EXT | "application/octet-stream";
const DEFAULT_MIME = "application/octet-stream" as const;
export const MANIFEST_MIMES = ["image/png", "image/jpeg", "image/webp", "text/plain", "application/zip", DEFAULT_MIME] as const satisfies readonly AllowedMime[];
// spellings of an allowlisted type (Windows reports .zip as application/x-zip-compressed)
const ALIASES: Record<string, AllowedMime> = {
  "application/x-zip-compressed": "application/zip",
  "application/x-zip": "application/zip",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
};
const SALT_RE = /^[A-Za-z0-9_-]{22}$/;

const ManifestFileSchema = z.strictObject({
  name: z.string().regex(LABEL_RE),
  kind: z.enum(["chat_export", "receipt", "screenshot"]),
  mime: z.enum(MANIFEST_MIMES),
  size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  sha256: z.string().regex(HEX64),
});

/**
 * Structural check only: version/prevPackId consistency against the case's packs is the seal
 * route's job (it answers 409 so the client re-fetches).
 */
export const ManifestSchema = z
  .strictObject({
    v: z.literal(1),
    caseId: z.string().regex(UUID),
    version: z.number().int().min(1).max(10_000),
    prevPackId: z.string().regex(UUID).nullable(),
    playbookId: z.enum(["in", "id"]),
    sealedAtClient: z.iso.datetime({ offset: false, precision: 3 }),
    files: z.array(ManifestFileSchema).min(1).max(100),
    fieldsSha256: z.string().regex(HEX64),
  })
  .superRefine((m, ctx) => {
    for (const [i, f] of m.files.entries()) {
      if (LABEL_RE.exec(f.name)?.[1] !== KIND_LABEL[f.kind]) ctx.addIssue({ code: "custom", path: ["files", i, "name"], message: "label does not match kind" });
      if (i > 0 && compareFiles(m.files[i - 1], f) > 0) ctx.addIssue({ code: "custom", path: ["files", i], message: "files must be sorted by sha256" });
    }
    if (new Set(m.files.map((f) => f.name)).size !== m.files.length) ctx.addIssue({ code: "custom", path: ["files"], message: "duplicate label" });
  });

export type Manifest = z.infer<typeof ManifestSchema>;
export type ManifestFile = Manifest["files"][number];

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const compareFiles = (a: ManifestFile, b: ManifestFile) => cmp(a.sha256, b.sha256) || cmp(a.name, b.name);

export async function manifestSha256(m: Manifest): Promise<string> {
  return sha256Hex(canonicalBytes(m));
}

export type ManifestFileInput = Pick<LocalFile, "id" | "kind" | "mime" | "size" | "sha256" | "addedAt"> & { blob?: Blob };

export function normMime(mime: string): AllowedMime {
  const m = mime.split(";")[0].trim().toLowerCase();
  if (m in EXT) return m as AllowedMime;
  return ALIASES[m] ?? DEFAULT_MIME;
}

/**
 * Neutral label per file: "<kind>-<n>.<ext>", n counting per kind in the order the files were added
 * (then by id). The device's original name is never used.
 */
export function labelFiles(files: ManifestFileInput[]): Map<string, string> {
  const ordered = [...files].sort((a, b) => cmp(a.addedAt, b.addedAt) || cmp(a.id, b.id));
  const counts: Record<string, number> = {};
  const out = new Map<string, string>();
  for (const f of ordered) {
    const n = (counts[f.kind] = (counts[f.kind] ?? 0) + 1);
    const mime = normMime(f.mime);
    const ext = mime === DEFAULT_MIME ? undefined : EXT[mime];
    out.set(f.id, `${KIND_LABEL[f.kind]}-${n}${ext ? `.${ext}` : ""}`);
  }
  return out;
}

/** The confirmed fields as committed by fieldsSha256: [{id, key, value}] sorted by id. */
export function confirmedFields(fields: ReviewField[]): Array<{ id: string; key: string; value: string }> {
  return fields
    .filter((f) => f.confirmed)
    .map((f) => ({ id: f.id, key: f.key, value: f.value }))
    .sort((a, b) => cmp(a.id, b.id));
}

/** 128 random bits, base64url (22 characters). Lives on the device and in the PDF, never on the server. */
export function newFieldsSalt(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The confirmed-fields document `{salt, fields: [{id, key, value}] sorted by id}` as canonical bytes,
 * and its SHA-256 (the manifest's fieldsSha256). The salt keeps the public hash from being matched
 * by guessing low-entropy values (an amount, a UTR).
 */
export async function fieldsDigest(fields: ReviewField[], salt: string): Promise<{ bytes: Uint8Array; sha256: string }> {
  if (!SALT_RE.test(salt)) throw new ManifestError("the fields salt must be 128 bits of base64url");
  const list = confirmedFields(fields);
  if (new Set(list.map((f) => f.id)).size !== list.length) throw new ManifestError("duplicate field id");
  const bytes = canonicalBytes({ salt, fields: list });
  return { bytes, sha256: await sha256Hex(bytes) };
}

export type BuildManifestInput = {
  caseId: string;
  version: number;
  prevPackId: string | null;
  files: ManifestFileInput[];
  fields: ReviewField[];
  playbookId: "in" | "id";
  sealedAtClient: string;
  /** Reuse a salt (re-building the same pack); omitted: a fresh one. Keep it on the device. */
  fieldsSalt?: string;
};

/**
 * Build the manifest and its SHA-256. Each file with a blob is re-hashed: a file whose bytes no
 * longer match the hash recorded when it was added is refused rather than sealed under a stale hash.
 */
export async function buildManifest(input: BuildManifestInput): Promise<{ manifest: Manifest; sha256: string; fieldsSalt: string }> {
  if ((input.version === 1) !== (input.prevPackId === null)) {
    throw new ManifestError("version 1 has no previous pack; later versions must reference one");
  }
  const fieldsSalt = input.fieldsSalt ?? newFieldsSalt();
  if (!SALT_RE.test(fieldsSalt)) throw new ManifestError("the fields salt must be 128 bits of base64url");
  const labels = labelFiles(input.files);
  const files: ManifestFile[] = [];
  for (const f of input.files) {
    let { sha256, size } = f;
    if (f.blob) {
      const actual = await sha256Hex(f.blob);
      if (actual !== f.sha256 || f.blob.size !== f.size) throw new ManifestError("a file changed since it was added");
      sha256 = actual;
      size = f.blob.size;
    }
    files.push({ name: labels.get(f.id)!, kind: f.kind, mime: normMime(f.mime), size, sha256 });
  }
  files.sort(compareFiles);

  const manifest = ManifestSchema.parse({
    v: 1,
    caseId: input.caseId,
    version: input.version,
    prevPackId: input.prevPackId,
    playbookId: input.playbookId,
    sealedAtClient: new Date(input.sealedAtClient).toISOString(),
    files,
    fieldsSha256: (await fieldsDigest(input.fields, fieldsSalt)).sha256,
  });
  return { manifest, sha256: await manifestSha256(manifest), fieldsSalt };
}
