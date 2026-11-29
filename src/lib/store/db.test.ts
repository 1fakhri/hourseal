import "fake-indexeddb/auto";
import { describe, it, expect } from "vitest";
import { sha256Hex } from "../evidence/hash";
import {
  saveCase, getCase, listCases, addFile, listFiles, saveJson, getJson, deleteCase, deleteFile,
  type LocalCase, type LocalFile,
} from "./db";

const mk = (id: string, openedAt: string): LocalCase => ({
  id, country: "in", role: "victim", tz: "Asia/Kolkata", openedAt, isDemo: false, status: "evidence",
});
const mkFile = (id: string, caseId: string, addedAt: string): LocalFile => ({
  id, caseId, kind: "receipt", name: id + ".png", mime: "image/png", size: 3,
  sha256: "x", blob: new Blob([new Uint8Array([1, 2, 3])]), addedAt,
});

describe("sha256Hex", () => {
  const abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  it("hashes abc", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(abc);
  });
  it("accepts ArrayBuffer and Blob", async () => {
    const u = new TextEncoder().encode("abc");
    expect(await sha256Hex(u.buffer as ArrayBuffer)).toBe(abc);
    expect(await sha256Hex(new Blob([u]))).toBe(abc);
  });
});

describe("store", () => {
  it("deletes one file and keeps the others", async () => {
    await addFile(mkFile("df1", "cdel", "2026-11-20T10:00:00Z"));
    await addFile(mkFile("df2", "cdel", "2026-11-20T10:01:00Z"));
    await deleteFile("df1");
    expect((await listFiles("cdel")).map((f) => f.id)).toEqual(["df2"]);
  });

  it("round-trips a case and its files (sorted by addedAt)", async () => {
    await saveCase(mk("c1", "2026-01-01T00:00:00Z"));
    await addFile(mkFile("f2", "c1", "2026-01-02T00:00:00Z"));
    await addFile(mkFile("f1", "c1", "2026-01-01T00:00:00Z"));
    await addFile(mkFile("other", "c2", "2026-01-01T00:00:00Z"));
    expect((await getCase("c1"))?.tz).toBe("Asia/Kolkata");
    expect(await getCase("nope")).toBeUndefined();
    const files = await listFiles("c1");
    expect(files.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(files[0].blob.size).toBe(3);
  });
  it("listCases newest first", async () => {
    await saveCase(mk("a", "2026-02-01T00:00:00Z"));
    await saveCase(mk("b", "2026-03-01T00:00:00Z"));
    const ids = (await listCases()).map((c) => c.id);
    expect(ids.indexOf("b")).toBeLessThan(ids.indexOf("a"));
  });
  it("stores generic JSON slots and Maps", async () => {
    await saveJson("j1", "fields", [{ a: 1 }]);
    expect(await getJson("j1", "fields")).toEqual([{ a: 1 }]);
    expect(await getJson("j1", "extraction")).toBeUndefined();
    const m = new Map([["T1", { kind: "phone", value: "123" }]]);
    await saveJson("j1", "tokenMap", m);
    const back = await getJson<Map<string, { kind: string; value: string }>>("j1", "tokenMap");
    expect(back).toBeInstanceOf(Map);
    expect(back?.get("T1")).toEqual({ kind: "phone", value: "123" });
  });
  it("deleteCase removes case, files and slots only for that case", async () => {
    await saveCase(mk("d1", "2026-04-01T00:00:00Z"));
    await addFile(mkFile("df", "d1", "2026-04-01T00:00:00Z"));
    await saveJson("d1", "fields", [1]);
    await saveJson("d1", "tokenMap", new Map([["a", 1]]));
    await saveJson("keep", "fields", [2]);
    await deleteCase("d1");
    expect(await getCase("d1")).toBeUndefined();
    expect(await listFiles("d1")).toEqual([]);
    expect(await getJson("d1", "fields")).toBeUndefined();
    expect(await getJson("d1", "tokenMap")).toBeUndefined();
    expect(await getJson("keep", "fields")).toEqual([2]);
  });
});
