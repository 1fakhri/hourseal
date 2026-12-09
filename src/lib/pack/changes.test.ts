import { describe, expect, it } from "vitest";
import { packChanges } from "./changes";

const f = (name: string, sha: string) => ({ name, kind: "receipt" as const, mime: "image/png" as const, size: 1, sha256: sha.repeat(64) });

describe("packChanges (UI gate 2, m10)", () => {
  it("names the new files and says when the report changed", () => {
    const v1 = { files: [f("receipt-1.png", "a")], fieldsSha256: "1".repeat(64) };
    expect(packChanges(v1, { files: [f("receipt-1.png", "a")], fieldsSha256: "2".repeat(64) })).toEqual({ files: [], report: true });
    expect(packChanges(v1, { files: [f("receipt-1.png", "a"), f("receipt-2.png", "b")], fieldsSha256: "1".repeat(64) })).toEqual({ files: ["receipt-2.png"], report: false });
  });
});
