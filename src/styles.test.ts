import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Mona Sans's tabular figures are a monospace set with a slashed zero (₹50,000 reads as code): never enable them
// (design-direction-v3 §2). Anything that ticks gets a fixed min-width instead. Walks every source file under src/.
const ROOT = import.meta.dirname;
const SELF = "styles.test.ts";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return d.name === "__fixtures__" ? [] : files(p);
    return /\.(css|tsx?|mjs)$/.test(d.name) ? [p] : [];
  });
}

function offenders(re: RegExp): string[] {
  const out: string[] = [];
  for (const f of files(ROOT)) {
    const rel = relative(ROOT, f).replaceAll("\\", "/");
    if (rel === SELF) continue;
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (re.test(line)) out.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
  }
  return out;
}

describe("type rules", () => {
  it("never turns on tabular figures (tabular-nums, tnum)", () => {
    expect(offenders(/tabular-nums|["']tnum["']|font-variant-numeric:\s*tabular/)).toEqual([]);
  });
});

// WCAG 1.4.11 (controller ruling, Task 1 fix round 1): a form control's identifying boundary is at least 3:1 against the
// white it sits on. The token is the lightest grey that passes; inputs and choice rows draw their boundary with it.
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("control boundaries", () => {
  const globals = readFileSync(join(ROOT, "app/globals.css"), "utf8");
  const control = /--color-control:\s*(#[0-9a-f]{6})/i.exec(globals)?.[1];

  it("the control boundary token is at least 3:1 against white, and only just (the lightest grey that passes)", () => {
    expect(control).toBeDefined();
    const ratio = contrast(control!, "#ffffff");
    expect(ratio).toBeGreaterThanOrEqual(3);
    expect(ratio).toBeLessThan(3.5);
    // the mockup's line-2 would fail: dividers keep it, controls may not
    expect(contrast(/--color-line-2:\s*(#[0-9a-f]{6})/i.exec(globals)![1], "#ffffff")).toBeLessThan(3);
  });

  it("inputs and choice rows draw their boundary with it", () => {
    const base = readFileSync(join(ROOT, "styles/base.css"), "utf8");
    for (const sel of [".input", ".choice"]) {
      const rule = new RegExp(`\\n  \\${sel} \\{[^}]*\\}`).exec(base)?.[0] ?? "";
      expect(rule, sel).toContain("inset 0 0 0 1px var(--control)");
    }
  });
});

// The fix wave of 15 Dec 2026 (pitch/video/VIDEO-NOTES.md "Product findings while capturing"): small grey text read as
// grey on grey on the wells, and a disabled "Make my report" looked faint. The lightest text token clears 5:1 on every
// grey surface it sits on and on white, and stays lighter than ink-2 (the hierarchy ink > ink-2 > ink-3 holds).
describe("text contrast", () => {
  const globals = readFileSync(join(ROOT, "app/globals.css"), "utf8");
  const token = (name: string) => /#[0-9a-f]{6}/i.exec(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(globals)![1])![0];

  it("ink-3 is at least 5:1 on paper, canvas, well, brand-tint and the chat ground", () => {
    for (const bg of ["paper", "canvas", "well", "brand-tint", "chat"]) {
      expect(contrast(token("ink-3"), token(bg)), bg).toBeGreaterThanOrEqual(5);
    }
  });

  it("keeps the hierarchy: ink darker than ink-2, ink-2 darker than ink-3", () => {
    expect(luminance(token("ink"))).toBeLessThan(luminance(token("ink-2")));
    expect(luminance(token("ink-2"))).toBeLessThan(luminance(token("ink-3")));
    expect(contrast(token("ink-2"), token("ink-3"))).toBeGreaterThanOrEqual(1.4);
  });

  it("a disabled button's words are ink-3 on canvas: at least 3:1, and its fill is not the primary's", () => {
    const base = readFileSync(join(ROOT, "styles/base.css"), "utf8");
    const rule = /\.btn:disabled,\s*\.btn\[aria-disabled="true"\] \{[^}]*\}/.exec(base)?.[0] ?? "";
    expect(rule).toContain("background: var(--canvas)");
    expect(rule).toContain("color: var(--ink-3)");
    expect(contrast(token("ink-3"), token("canvas"))).toBeGreaterThanOrEqual(3);
  });
});

// "Paid to" wrapped onto two lines in What the AI sees at 1280: a receipt's labels never wrap (their values do).
describe("receipt labels", () => {
  it("a receipt row's label is nowrap and does not shrink", () => {
    const base = readFileSync(join(ROOT, "styles/base.css"), "utf8");
    const rule = /\n {2}\.receipt-rows dt \{[^}]*\}/.exec(base)?.[0] ?? "";
    expect(rule).toContain("white-space: nowrap");
    expect(rule).toContain("flex: none");
  });
});

describe("the Check pair's receipt labels", () => {
  it("never wrap; the value takes the wrap", () => {
    const check = readFileSync(join(ROOT, "styles/check.css"), "utf8");
    const label = /\.pair \.receipt-rows span:first-child \{[^}]*\}/.exec(check)?.[0] ?? "";
    expect(label).toContain("white-space: nowrap");
    expect(label).toContain("flex: none");
    expect(/\.pair \.receipt-rows span:last-child \{[^}]*min-width: 0;[^}]*\}/.test(check)).toBe(true);
  });
});
