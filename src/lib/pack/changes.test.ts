import { describe, expect, it } from "vitest";
import type { ReviewField } from "@/lib/review/buildFields";
import { fieldsDigest, newFieldsSalt } from "./manifest";
import { packChanges } from "./changes";

const f = (name: string, sha: string) => ({ name, kind: "receipt" as const, mime: "image/png" as const, size: 1, sha256: sha.repeat(64) });
const field = (id: string, value: string, confirmed = true): ReviewField =>
  ({ id, key: id as ReviewField["key"], label: id, value, source: { kind: "user" }, status: "ok", confirmed });
/** A sealed version as the device stores it: each version is sealed with a fresh salt (PackScreen's build()). */
async function sealed(files: ReturnType<typeof f>[], fields: ReviewField[]) {
  return { manifest: { files, fieldsSha256: (await fieldsDigest(fields, newFieldsSalt())).sha256 }, fields };
}

describe("packChanges (UI gate 2, m10; final review Minor 2)", () => {
  const fields = [field("payment.amount", "50000"), field("suspect.upi", "secure.helpdesk.mh@okaxis")];

  it("a reseal that only adds a file does not claim the report changed, though the fresh salt changes the hash", async () => {
    const v1 = await sealed([f("receipt-1.png", "a")], fields);
    const v2 = await sealed([f("receipt-1.png", "a"), f("receipt-2.png", "b")], structuredClone(fields));
    expect(v1.manifest.fieldsSha256).not.toBe(v2.manifest.fieldsSha256);
    expect(packChanges(v1, v2)).toEqual({ files: ["receipt-2.png"], report: false });
  });

  it("an edited or newly confirmed answer is a changed report; order, labels and statuses are not", async () => {
    const v1 = await sealed([f("receipt-1.png", "a")], fields);
    const edited = await sealed([f("receipt-1.png", "a")], [field("payment.amount", "49999"), fields[1]]);
    expect(packChanges(v1, edited)).toEqual({ files: [], report: true });
    // an answer only now confirmed is new in the sealed record (fieldsSha256 commits the confirmed answers)
    const v0 = await sealed([f("receipt-1.png", "a")], [fields[0], field("suspect.upi", "secure.helpdesk.mh@okaxis", false)]);
    expect(packChanges(v0, v1).report).toBe(true);
    // the same confirmed answers in another order, with a label or status that changed: not a change
    const same = await sealed([f("receipt-1.png", "a")], [{ ...fields[1], label: "UPI ID" }, { ...fields[0], status: "needs-check" }]);
    expect(packChanges(v1, same).report).toBe(false);
  });

  it("a version stored without its fields: the report is never claimed changed", async () => {
    const v1 = await sealed([f("receipt-1.png", "a")], fields);
    expect(packChanges({ manifest: v1.manifest }, { ...v1, fields: [field("payment.amount", "1")] }).report).toBe(false);
  });
});
