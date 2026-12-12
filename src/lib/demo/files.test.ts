// The demo arrival (fix-demo-flake): the sample files used to wait 10 to 37 s on production because the receipt
// reader's ~6 MB download started at the same moment and starved the 600 KB font the receipts are drawn with. The
// files are now built first, the reader download starts after, and a build that fails or never ends is an error the
// screen can show with "Try again", never an empty list forever.
import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoFilesError, loadSamples } from "./files";

const file = (n: string) => new File(["x"], n);
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

afterEach(() => vi.useRealTimers());

describe("loadSamples", () => {
  it("starts the receipt reader download only after the sample files are built", async () => {
    const built = deferred<File[]>();
    const order: string[] = [];
    const preload = vi.fn(() => order.push("preload"));
    const add = vi.fn(async () => void order.push("add"));
    const done = loadSamples({ build: () => built.promise, preload, add });
    await Promise.resolve();
    await Promise.resolve();
    expect(preload).not.toHaveBeenCalled(); // nothing competes with the font and the samples while they download
    expect(add).not.toHaveBeenCalled();
    built.resolve([file("in-chat.zip"), file("in-receipt.png")]);
    await done;
    expect(order).toEqual(["preload", "add"]);
    expect(add).toHaveBeenCalledWith([expect.objectContaining({ name: "in-chat.zip" }), expect.objectContaining({ name: "in-receipt.png" })]);
  });

  it("turns a failed build into a DemoFilesError and adds nothing", async () => {
    const add = vi.fn(async () => {});
    const preload = vi.fn();
    await expect(loadSamples({ build: () => Promise.reject(new Error("demo file missing")), preload, add })).rejects.toBeInstanceOf(DemoFilesError);
    expect(add).not.toHaveBeenCalled();
    expect(preload).not.toHaveBeenCalled();
  });

  it("gives up on a build that never ends, and ignores it if it finishes later", async () => {
    vi.useFakeTimers();
    const built = deferred<File[]>();
    const add = vi.fn(async () => {});
    const done = loadSamples({ build: () => built.promise, add, timeoutMs: 1_000 });
    const caught = done.catch((x: unknown) => x);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await caught).toBeInstanceOf(DemoFilesError);
    built.resolve([file("in-chat.zip")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(add).not.toHaveBeenCalled(); // a retry adds them; the abandoned try never does
  });
});
