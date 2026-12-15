import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLE_FILES, SAMPLE_VERIFY_ID } from "./sample";

// Task 9a, carried item 1 (ruling, Task 8): the sample case's pack offers its two files for download on its verify page,
// so a judge can drop them and watch the seal hold. They must be the exact bytes that were sealed: their SHA-256 equals
// the fingerprints in the sealed manifest (recorded in build/sample-seal/result.json beside the seal's other artefacts).
const APP = join(import.meta.dirname, "../..");
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("the sample pack's files", () => {
  it("are the receipt and the chat export, served from /sample/", () => {
    expect(SAMPLE_FILES.map((f) => f.name)).toEqual(["receipt-1.png", "chat-export-1.zip"]);
    for (const f of SAMPLE_FILES) expect(f.href).toBe(`/sample/${f.name}`);
  });

  it.each(SAMPLE_FILES.map((f) => [f.name, f] as const))("public%s is the sealed bytes (SHA-256 and size)", (_, f) => {
    const bytes = readFileSync(join(APP, "public", f.href));
    expect(bytes.length).toBe(f.size);
    expect(sha256(bytes)).toBe(f.sha256);
  });

  // the seal's own record, outside the app repo: checked where it is present (the ht workspace), skipped elsewhere
  const result = join(APP, "../build/sample-seal/result.json");
  it.skipIf(!existsSync(result))("match the sealed fingerprints in build/sample-seal/result.json", () => {
    const r = JSON.parse(readFileSync(result, "utf8")) as { slug: string; files: Array<{ name: string; size: number; sha256: string }> };
    expect(r.slug).toBe(SAMPLE_VERIFY_ID);
    expect(SAMPLE_FILES.map(({ name, size, sha256 }) => ({ name, size, sha256 }))).toEqual(r.files.map(({ name, size, sha256 }) => ({ name, size, sha256 })));
  });
});
