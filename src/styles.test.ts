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
