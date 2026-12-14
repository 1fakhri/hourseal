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
