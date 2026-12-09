import { describe, expect, it } from "vitest";
import { proves, verdict, type VerdictInput } from "./verdict";

const base: VerdictInput = { unchanged: 0, different: 0, unreadable: 0, pending: 0, seal: "ok", sealed: 2, matched: 0 };

describe("verdict", () => {
  it("nothing dropped: no verdict", () => {
    expect(verdict(base).kind).toBe("none");
  });
  it("still hashing or still checking the seal: checking", () => {
    expect(verdict({ ...base, unchanged: 1, pending: 1 }).kind).toBe("checking");
    expect(verdict({ ...base, unchanged: 1, seal: "checking" }).kind).toBe("checking");
  });
  it("all unchanged: a green verdict with the count", () => {
    const v = verdict({ ...base, unchanged: 2, matched: 2 });
    expect(v).toMatchObject({ kind: "unchanged", headline: "2 files unchanged since sealing" });
    expect(v.detail).toBe("Every sealed file matches.");
    expect(verdict({ ...base, unchanged: 1, matched: 1 })).toMatchObject({ headline: "1 file unchanged since sealing", detail: "1 sealed file not checked yet." });
  });
  it("any different: a red headline that says only that; the unchanged files on their own green line (M3)", () => {
    const v = verdict({ ...base, unchanged: 2, different: 1, matched: 2, names: ["edited.txt"] });
    expect(v).toMatchObject({ kind: "different", headline: "1 file is different" });
    expect(v.headline).not.toContain("·");
    expect(v.others).toEqual([{ tone: "ok", text: "2 other files unchanged since sealing" }]);
    expect(verdict({ ...base, unchanged: 1, different: 1, matched: 1 }).others).toEqual([{ tone: "ok", text: "1 other file unchanged since sealing" }]);
    expect(verdict({ ...base, different: 1 }).others).toBeUndefined();
    expect(v.detail).toContain("edited.txt is not the file that was sealed");
    expect(verdict({ ...base, different: 2, names: ["a.png", "b.png"] }).headline).toBe("2 files are different");
    expect(verdict({ ...base, different: 2, names: ["a.png", "b.png"] }).detail).toContain("a.png and b.png are not the files that were sealed");
  });
  it("a file that could not be read is counted, never as different", () => {
    const v = verdict({ ...base, unchanged: 1, unreadable: 1, matched: 1 });
    expect(v).toMatchObject({ kind: "unreadable", headline: "1 file couldn't be read" });
    expect(v.others).toEqual([{ tone: "ok", text: "1 other file unchanged since sealing" }]);
  });
  it("the seal failed: no green or red verdict, whatever the files say", () => {
    const v = verdict({ ...base, unchanged: 2, matched: 2, seal: "failed" });
    expect(v).toMatchObject({ kind: "unconfirmed", headline: "This pack's seal could not be confirmed" });
    expect(v.headline).not.toMatch(/unchanged/);
  });
});

describe("proves (conditional on the results)", () => {
  const ok = { seal: "ok" as const, time: "6 Dec 2026, 14:55:42 UTC", authority: "FreeTSA" };
  it("before any drop: what a match would prove", () => {
    const p = proves({ ...ok, kind: "none", unchanged: 0 });
    expect(p.title).toBe("It proves");
    expect(p.body).toMatch(/^If a file you check matches, it is byte for byte the file sealed at 6 Dec 2026, 14:55:42 UTC by FreeTSA/);
    expect(p.tone).toBe("ok"); // the seal itself is confirmed
  });
  it("all unchanged: the checked files are the sealed ones", () => {
    const p = proves({ ...ok, kind: "unchanged", unchanged: 2 });
    expect(p.body).toMatch(/^The 2 files you checked are, byte for byte, the files sealed at/);
    expect(p.tone).toBe("ok");
  });
  it("one file different: only the unchanged ones are proven; the different one is not", () => {
    const p = proves({ ...ok, kind: "different", unchanged: 1 });
    expect(p.body).toMatch(/^The 1 unchanged file is, byte for byte, the file sealed at/);
    expect(p.body).toContain("The different file is not");
    expect(p.tone).toBe("neutral"); // never green next to a red row
    expect(proves({ ...ok, kind: "different", unchanged: 0 }).body).toMatch(/^None of the files you checked is a sealed file/);
  });
  it("several files different: the different files are named in the plural", () => {
    const p = proves({ ...ok, kind: "different", unchanged: 1, different: 2 });
    expect(p.body).toMatch(/^The 1 unchanged file is, byte for byte, the file sealed at/);
    expect(p.body).toContain("The 2 different files are not: they may be edited copies");
    expect(p.body).not.toContain("The different file is not");
  });
  it("a file that couldn't be read: what the unchanged ones prove, and that the unread one proves nothing", () => {
    const p = proves({ ...ok, kind: "unreadable", unchanged: 1, unreadable: 1 });
    expect(p.body).toMatch(/^The 1 unchanged file is, byte for byte, the file sealed at 6 Dec 2026, 14:55:42 UTC by FreeTSA/);
    expect(p.body).toContain("A file we couldn't read proves nothing either way.");
    expect(p.body).not.toMatch(/^If a file/);
    const two = proves({ ...ok, kind: "unreadable", unchanged: 2, unreadable: 2 });
    expect(two.body).toMatch(/^The 2 unchanged files are/);
    expect(two.body).toContain("Files we couldn't read prove nothing either way.");
    // nothing readable yet: still what a match would prove
    expect(proves({ ...ok, kind: "unreadable", unchanged: 0, unreadable: 1 }).body).toMatch(/^If a file you check matches/);
  });
  it("the seal failed: titled \"What this means\", proves nothing", () => {
    const p = proves({ seal: "failed", kind: "unconfirmed", unchanged: 2 });
    expect(p.title).toBe("What this means");
    expect(p.body).toBe("This pack's seal could not be confirmed, so this page proves nothing about these files.");
    expect(p.tone).toBe("neutral");
  });
  it("still checking the seal", () => {
    expect(proves({ seal: "checking", kind: "none", unchanged: 0 }).body).toBe("Waiting for the timestamp check to finish.");
  });
});
