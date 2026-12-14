// The pen's ring never stays invisible (V3 T5 fix round 1, review item 4): while it draws, a ring is hidden until its
// strokes are measured; a measurement that fails (0, or a throw) falls back to the ring drawn in full, no animation.
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { PenConnector, PenRing } from "./PenRing";

const proto = SVGElement.prototype as unknown as Record<string, unknown>;
const stub = (name: string, fn: () => unknown) => {
  const had = Object.prototype.hasOwnProperty.call(proto, name);
  const old = proto[name];
  proto[name] = fn;
  return () => (had ? (proto[name] = old) : delete proto[name]);
};
let undo: Array<() => void> = [];
afterEach(() => {
  undo.forEach((u) => u());
  undo = [];
});

const ring = (c: HTMLElement) => c.querySelector(".ringed")!;

describe("PenRing: a failed measurement still shows the ring", () => {
  it("getTotalLength returns 0: the ring ends drawn in full, not hidden", async () => {
    undo.push(stub("getScreenCTM", () => ({ a: 1 })), stub("getTotalLength", () => 0));
    const { container } = render(<PenRing draw>₹49,999.00</PenRing>);
    await waitFor(() => expect(ring(container).classList.contains("pen-wait")).toBe(false));
    expect(ring(container).classList.contains("draw")).toBe(false);
    expect(ring(container).querySelectorAll("svg.pen-ring path")).toHaveLength(2);
  });

  it("getTotalLength throws: the same, no error", async () => {
    undo.push(
      stub("getScreenCTM", () => ({ a: 1 })),
      stub("getTotalLength", () => {
        throw new Error("not rendered");
      }),
    );
    const { container } = render(<PenRing draw>₹49,999.00</PenRing>);
    await waitFor(() => expect(ring(container).classList.contains("pen-wait")).toBe(false));
    expect(ring(container).classList.contains("draw")).toBe(false);
  });

  it("not drawing: shown at once", () => {
    const { container } = render(<PenRing>₹49,999.00</PenRing>);
    expect(ring(container).className).toBe("ringed");
  });
});

describe("PenConnector: nothing left pending after unmount", () => {
  it("cancels its frame and ignores the fonts promise once unmounted", async () => {
    let resolveFonts: () => void = () => {};
    const fonts = { ready: new Promise<void>((r) => (resolveFonts = r)) };
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    let roCallback: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          roCallback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { unmount } = render(
      <div>
        <span id="a">a</span>
        <span id="b">b</span>
        <PenConnector a="a" b="b" />
      </div>,
    );
    roCallback(); // a resize queues a frame
    unmount();
    expect(cancel).toHaveBeenCalled();
    resolveFonts();
    await fonts.ready; // a measure after unmount would warn about a state update; nothing runs
    vi.unstubAllGlobals();
    cancel.mockRestore();
    delete (document as unknown as Record<string, unknown>).fonts;
  });
});
