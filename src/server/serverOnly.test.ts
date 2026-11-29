import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// L11: server modules must fail the build if a client component ever imports them.
const dir = __dirname;
const isModule = (f: string) => f.endsWith(".ts") && !f.endsWith(".test.ts");
const secretReaders = ["../lib/ai/gemini.ts", "../lib/ai/groq.ts"];

describe("server-only import guard", () => {
  it.each(readdirSync(dir).filter(isModule))("src/server/%s", (f) => {
    expect(readFileSync(join(dir, f), "utf8")).toMatch(/^import "server-only";$/m);
  });
  it.each(secretReaders)("src/lib module %s (reads a secret)", (f) => {
    expect(readFileSync(join(dir, f), "utf8")).toMatch(/^import "server-only";$/m);
  });
});
