import { describe, expect, it } from "vitest";
import { assertAcceptableImage, createSerialEngine, fitSize } from "./guard";

describe("assertAcceptableImage", () => {
  it("accepts png/jpeg/webp under 10 MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) expect(() => assertAcceptableImage({ size: 1000, type })).not.toThrow();
  });
  it("rejects oversize, wrong MIME and empty", () => {
    expect(() => assertAcceptableImage({ size: 10 * 1024 * 1024 + 1, type: "image/png" })).toThrow(/too large/);
    expect(() => assertAcceptableImage({ size: 10, type: "application/pdf" })).toThrow(/Unsupported/);
    expect(() => assertAcceptableImage({ size: 10, type: "image/svg+xml" })).toThrow(/Unsupported/);
    expect(() => assertAcceptableImage({ size: 10, type: "" })).toThrow(/Unsupported/);
    expect(() => assertAcceptableImage({ size: 0, type: "image/png" })).toThrow(/empty/);
  });
});

describe("fitSize", () => {
  it("leaves small images alone and downsizes large ones keeping aspect", () => {
    expect(fitSize(1000, 2400)).toBeNull();
    expect(fitSize(4800, 2400)).toEqual({ width: 2400, height: 1200 });
    expect(fitSize(1200, 9600)).toEqual({ width: 300, height: 2400 });
    expect(() => fitSize(0, 10)).toThrow();
  });
});

describe("createSerialEngine", () => {
  it("never terminates a worker while a job is in flight", async () => {
    const log: string[] = [];
    let n = 0;
    const run = createSerialEngine<{ id: number; busy: boolean }>({
      create: async (k) => {
        log.push(`create ${k}`);
        return { id: ++n, busy: false };
      },
      terminate: async (w) => {
        log.push(`terminate ${w.id} busy=${w.busy}`);
      },
    });
    const job = (name: string) => async (w: { id: number; busy: boolean }) => {
      w.busy = true;
      log.push(`start ${name}@${w.id}`);
      await new Promise((r) => setTimeout(r, 20));
      log.push(`end ${name}`);
      w.busy = false;
      return name;
    };
    const [a, b, c] = await Promise.all([run("eng", job("A")), run("eng+ind", job("B")), run("eng+ind", job("C"))]);
    expect([a, b, c]).toEqual(["A", "B", "C"]);
    expect(log).toEqual([
      "create eng", "start A@1", "end A",
      "terminate 1 busy=false", "create eng+ind", "start B@2", "end B",
      "start C@2", "end C",
    ]);
  });
  it("keeps working after a failed job", async () => {
    const run = createSerialEngine<number>({ create: async () => 1, terminate: async () => {} });
    await expect(run("eng", async () => { throw new Error("x"); })).rejects.toThrow("x");
    await expect(run("eng", async () => 5)).resolves.toBe(5);
  });
});
