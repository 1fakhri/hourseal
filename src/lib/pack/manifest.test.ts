import { describe, expect, it } from "vitest";
import type { LocalFile } from "@/lib/store/db";
import { sha256Hex } from "@/lib/evidence/hash";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { buildManifest, canonicalJson, confirmedFields, fieldsDigest, manifestSha256, ManifestError, ManifestSchema } from "./manifest";

const CASE = "6f1c1d2e-8b0a-4c39-9a51-0d7c3b9e2a11";
const enc = new TextEncoder();

let n = 0;
const fld = (key: FieldKey, value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
  id: `${key}:${++n}`,
  key,
  label: key,
  value,
  source: { kind: "user" },
  status: "ok",
  confirmed: true,
  ...extra,
});

// Raw identifiers from the India fixture case: none of them may appear in a manifest.
const RAW = ["50000", "418297365012", "rbi.safecustody@oksbi", "50100123456789", "+919876543210", "9876543210", "XXXX1234", "HDFC Bank", "Rohan Verma", "digital arrest"];
const fields = (): ReviewField[] => [
  fld("payment.amount", "50000"),
  fld("payment.time", "2026-11-20T21:41:00+05:30"),
  fld("payment.ref", "418297365012"),
  fld("suspect.upi", "rbi.safecustody@oksbi"),
  fld("suspect.account", "50100123456789"),
  fld("suspect.bank", "HDFC Bank"),
  fld("suspect.phone", "+919876543210"),
  fld("suspect.name", "Rohan Verma"),
  fld("victim.account", "XXXX1234"),
  fld("scam.narrative", "A caller said I was under digital arrest and told me to pay."),
  fld("scam.type", "Other", { confirmed: false }),
];

async function file(kind: LocalFile["kind"], name: string, mime: string, text: string, addedAt: string): Promise<LocalFile> {
  const bytes = enc.encode(text);
  return {
    id: `f-${name}`,
    caseId: CASE,
    kind,
    name,
    mime,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    blob: new Blob([bytes], { type: mime }),
    addedAt,
  };
}

async function files() {
  return [
    await file("chat_export", "WhatsApp Chat with Rohan Verma.txt", "text/plain", "20/11/2026, 21:41 - Rohan Verma: pay 50000 to rbi.safecustody@oksbi", "2026-11-20T17:00:00.000Z"),
    await file("receipt", "Screenshot_20261120_214130_GPay 418297365012.png", "image/png", "png-bytes-1", "2026-11-20T17:01:00.000Z"),
    await file("receipt", "IMG-20261120-WA0003.jpg", "image/jpeg", "jpeg-bytes-2", "2026-11-20T17:02:00.000Z"),
    await file("screenshot", "Rohan Verma profile.webp", "image/webp", "webp-bytes-3", "2026-11-20T17:03:00.000Z"),
  ];
}

const base = async () => ({
  caseId: CASE,
  version: 1,
  prevPackId: null,
  files: await files(),
  fields: fields(),
  playbookId: "in" as const,
  sealedAtClient: "2026-11-20T17:05:00.000Z",
});

describe("canonicalJson", () => {
  it("sorts keys at every depth and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: [{ d: "x", c: null }], "é": true, A: 0 })).toBe('{"A":0,"a":[{"c":null,"d":"x"}],"b":1,"é":true}');
  });
  it("refuses values JSON cannot carry exactly", () => {
    expect(() => canonicalJson({ a: undefined })).toThrow();
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
    expect(() => canonicalJson({ a: 1.5 })).toThrow();
    expect(() => canonicalJson(new Date())).toThrow();
  });
});

describe("buildManifest", () => {
  it("manifest hash is stable across key order", async () => {
    const b0 = await base();
    const a = await buildManifest(b0);
    // the same manifest with its keys (and file entry keys) in reverse order hashes the same
    const reversed = Object.fromEntries(Object.entries(a.manifest).reverse()) as typeof a.manifest;
    reversed.files = a.manifest.files.map((f) => Object.fromEntries(Object.entries(f).reverse())) as typeof a.manifest.files;
    expect(await manifestSha256(reversed)).toBe(a.sha256);
    // input order of files and fields does not matter either
    const b = await buildManifest({ ...b0, files: [...b0.files].reverse(), fields: [...b0.fields].reverse(), fieldsSalt: a.fieldsSalt });
    expect(b.sha256).toBe(a.sha256);
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.sha256).toBe(await sha256Hex(enc.encode(canonicalJson(a.manifest))));
  });

  it("manifest contains no field values", async () => {
    const { manifest } = await buildManifest(await base());
    const json = canonicalJson(manifest).toLowerCase();
    for (const raw of RAW) expect(json).not.toContain(raw.toLowerCase());
    expect(Object.keys(manifest).sort()).toEqual(["caseId", "fieldsSha256", "files", "playbookId", "prevPackId", "sealedAtClient", "v", "version"]);
  });

  it("manifest file names are neutral labels", async () => {
    const { manifest } = await buildManifest(await base());
    const names = manifest.files.map((f) => f.name).sort();
    expect(names).toEqual(["chat-export-1.txt", "receipt-1.png", "receipt-2.jpg", "screenshot-1.webp"]);
    // receipts are numbered in the order they were added, not by hash
    const r1 = manifest.files.find((f) => f.name === "receipt-1.png")!;
    expect(r1.mime).toBe("image/png");
    // files are sorted by sha256
    const hashes = manifest.files.map((f) => f.sha256);
    expect(hashes).toEqual([...hashes].sort());
  });

  it("fieldsSha256 commits to the confirmed fields only, as {salt, fields: [{id,key,value}] sorted by id}", async () => {
    const fs = fields();
    const { manifest, fieldsSalt } = await buildManifest({ ...(await base()), fields: fs });
    const confirmed = fs.filter((f) => f.confirmed).map((f) => ({ id: f.id, key: f.key, value: f.value }));
    confirmed.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    expect(manifest.fieldsSha256).toBe(await sha256Hex(enc.encode(canonicalJson({ fields: confirmed, salt: fieldsSalt }))));
    expect((await fieldsDigest(fs, fieldsSalt)).sha256).toBe(manifest.fieldsSha256);
    // an unconfirmed field's value does not change the hash; a confirmed one does
    const changedUnconfirmed = fs.map((f) => (f.key === "scam.type" ? { ...f, value: "Investment" } : f));
    expect((await fieldsDigest(changedUnconfirmed, fieldsSalt)).sha256).toBe(manifest.fieldsSha256);
    const changedConfirmed = fs.map((f) => (f.key === "payment.amount" ? { ...f, value: "49999" } : f));
    expect((await fieldsDigest(changedConfirmed, fieldsSalt)).sha256).not.toBe(manifest.fieldsSha256);
  });

  it("fieldsSha256 is salted: two seals of the same fields differ; the salt recomputes it", async () => {
    const fs = fields();
    const b = await base();
    const one = await buildManifest({ ...b, fields: fs });
    const two = await buildManifest({ ...b, fields: fs });
    expect(one.fieldsSalt).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(one.fieldsSalt).not.toBe(two.fieldsSalt);
    expect(one.manifest.fieldsSha256).not.toBe(two.manifest.fieldsSha256);
    // the salt is never in the (public) manifest
    expect(canonicalJson(one.manifest)).not.toContain(one.fieldsSalt);
    expect(Object.keys(one.manifest)).not.toContain("fieldsSalt");
    // with the salt and the fields, anyone recomputes the sealed value
    const doc = { salt: one.fieldsSalt, fields: confirmedFields(fs) };
    expect(await sha256Hex(enc.encode(canonicalJson(doc)))).toBe(one.manifest.fieldsSha256);
    expect((await fieldsDigest(fs, one.fieldsSalt)).sha256).toBe(one.manifest.fieldsSha256);
    // a given salt is reused (re-building the same pack is deterministic)
    const again = await buildManifest({ ...b, fields: fs, fieldsSalt: one.fieldsSalt });
    expect(again.sha256).toBe(one.sha256);
    await expect(buildManifest({ ...b, fields: fs, fieldsSalt: "short" })).rejects.toBeInstanceOf(ManifestError);
  });

  it("stores only allowlisted MIME types; anything else is application/octet-stream", async () => {
    const b = await base();
    const odd = [
      await file("receipt", "a.gif", "image/gif", "gif", "2026-11-20T18:00:00.000Z"),
      await file("screenshot", "b.heic", "image/heic", "heic", "2026-11-20T18:01:00.000Z"),
      await file("chat_export", "c.zip", "application/x-zip-compressed", "zip", "2026-11-20T18:02:00.000Z"),
      await file("receipt", "d", "", "none", "2026-11-20T18:03:00.000Z"),
      await file("receipt", "e.html", "text/html; charset=utf-8", "<b>", "2026-11-20T18:04:00.000Z"),
    ];
    const { manifest } = await buildManifest({ ...b, files: [...b.files, ...odd] });
    const allowed = ["image/png", "image/jpeg", "image/webp", "text/plain", "application/zip", "application/octet-stream"];
    for (const f of manifest.files) expect(allowed).toContain(f.mime);
    const byHash = (h: string) => manifest.files.find((f) => f.sha256 === h)!;
    expect(byHash(odd[0].sha256)).toMatchObject({ mime: "application/octet-stream", name: "receipt-3" });
    expect(byHash(odd[1].sha256).mime).toBe("application/octet-stream");
    expect(byHash(odd[2].sha256)).toMatchObject({ mime: "application/zip", name: "chat-export-2.zip" });
    expect(byHash(odd[4].sha256).mime).toBe("application/octet-stream");
    const gif = { ...manifest, files: manifest.files.map((f) => (f.sha256 === odd[0].sha256 ? { ...f, mime: "image/gif" } : f)) };
    expect(ManifestSchema.safeParse(gif).success).toBe(false);
  });

  it("version 2 references version 1", async () => {
    const v1 = await buildManifest(await base());
    const packId = "0d4c1a7e-3f5b-4a2c-9e1d-7b6a5c4d3e2f";
    const extra = await file("receipt", "late receipt.png", "image/png", "png-bytes-4", "2026-11-21T09:00:00.000Z");
    const b = await base();
    const v2 = await buildManifest({ ...b, version: 2, prevPackId: packId, files: [...b.files, extra] });
    expect(v2.manifest.version).toBe(2);
    expect(v2.manifest.prevPackId).toBe(packId);
    expect(v1.manifest.prevPackId).toBeNull();
    // every v1 file is still listed with the same hash in v2: old files still verify against v1 and v2
    for (const f of v1.manifest.files) expect(v2.manifest.files).toContainEqual(f);
    expect(v2.manifest.files.find((f) => f.name === "receipt-3.png")?.sha256).toBe(extra.sha256);
    expect(v2.sha256).not.toBe(v1.sha256);
    expect(() => ManifestSchema.parse(v2.manifest)).not.toThrow();
  });

  it("refuses a file whose bytes no longer match its recorded hash", async () => {
    const b = await base();
    b.files[1] = { ...b.files[1], sha256: "0".repeat(64) };
    await expect(buildManifest(b)).rejects.toBeInstanceOf(ManifestError);
  });

  it("refuses version 1 with a previous pack, or version 2 without one", async () => {
    await expect(buildManifest({ ...(await base()), prevPackId: "0d4c1a7e-3f5b-4a2c-9e1d-7b6a5c4d3e2f" })).rejects.toBeInstanceOf(ManifestError);
    await expect(buildManifest({ ...(await base()), version: 2 })).rejects.toBeInstanceOf(ManifestError);
  });

  it("the schema accepts what buildManifest makes and refuses extra keys or raw names", async () => {
    const { manifest } = await buildManifest(await base());
    expect(ManifestSchema.safeParse(manifest).success).toBe(true);
    expect(ManifestSchema.safeParse({ ...manifest, note: "Rohan Verma" }).success).toBe(false);
    const named = { ...manifest, files: manifest.files.map((f, i) => (i === 0 ? { ...f, name: "WhatsApp Chat with Rohan Verma.txt" } : f)) };
    expect(ManifestSchema.safeParse(named).success).toBe(false);
    const wrongKind = { ...manifest, files: manifest.files.map((f) => ({ ...f, name: f.name.replace(/^receipt/, "screenshot") })) };
    expect(ManifestSchema.safeParse(wrongKind).success).toBe(false);
    const unsorted = { ...manifest, files: [...manifest.files].reverse() };
    expect(ManifestSchema.safeParse(unsorted).success).toBe(false);
  });
});
