import { describe, expect, it } from "vitest";
import { formatUtc, judgeFile } from "./match";

const a = { name: "receipt-1.png", kind: "receipt", mime: "image/png", size: 100, sha256: "a".repeat(64) } as const;
const b = { name: "chat-export-1.txt", kind: "chat_export", mime: "text/plain", size: 50, sha256: "b".repeat(64) } as const;

describe("judgeFile", () => {
  it("matches any sealed file by sha256", () => {
    expect(judgeFile({ sha256: b.sha256, size: 1, type: "" }, [a, b])).toEqual({ status: "unchanged", label: "chat-export-1.txt" });
  });
  it("offers the same-size file, then the same-type file, else none", () => {
    expect(judgeFile({ sha256: "c".repeat(64), size: 100, type: "" }, [a, b])).toMatchObject({ status: "different", closest: a, why: "same size" });
    expect(judgeFile({ sha256: "c".repeat(64), size: 7, type: "text/plain" }, [a, b])).toMatchObject({ closest: b, why: "same type" });
    expect(judgeFile({ sha256: "c".repeat(64), size: 7, type: "" }, [a, b])).toMatchObject({ closest: null, why: null });
  });
});

describe("formatUtc", () => {
  it("is fixed to UTC", () => {
    expect(formatUtc("2026-11-29T14:03:07.000Z")).toBe("29 Nov 2026, 14:03:07 UTC");
  });
});
