import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANDING_CROPS } from "../e2e/helpers/landingCrops";
import { SAMPLE_VERIFY_ID } from "./lib/sample";

// V3 Task 9b: the landing's crops come from the app, the README and DEVELOPING.md describe v3, and the sample note on
// the sample verify page is ink on the neutral well (task-9-carry 9b items 2, 3, 6, 7).
const APP = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(APP, p), "utf8");

/** Every `/landing/<name>.png` the landing draws, with the width and height its tag declares. */
function landingImages(): Array<{ file: string; name: string; width: number; height: number }> {
  const dir = join(APP, "src/components/landing");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => {
      const src = readFileSync(join(dir, f), "utf8");
      const out: Array<{ file: string; name: string; width: number; height: number }> = [];
      // <img src="/landing/x.png" width={a} height={b}> and <source srcSet="/landing/x.png" width={a} height={b}>
      for (const m of src.matchAll(/(?:src|srcSet)="\/landing\/([\w-]+)\.png"\s+width=\{(\d+)\}\s+height=\{(\d+)\}/g))
        out.push({ file: f, name: m[1], width: Number(m[2]), height: Number(m[3]) });
      // HowItWorks draws its four phone crops from a list (SHOTS), all at 390 x 844
      const shots = /const SHOTS = \[([^\]]+)\]/.exec(src);
      if (shots) for (const n of shots[1].matchAll(/"([\w-]+)"/g)) out.push({ file: f, name: n[1], width: 390, height: 844 });
      return out;
    });
}

/** A PNG's pixel size, from its IHDR chunk. */
function pngSize(path: string): [number, number] {
  const b = readFileSync(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe("landing crops come from the app (brief step 3)", () => {
  it("every image the landing draws has an app crop", () => {
    const names = [...new Set(landingImages().map((i) => i.name))].sort();
    expect(names).toHaveLength(12);
    const app = LANDING_CROPS.filter((c) => c.source === "app").map((c) => c.name);
    for (const n of names) expect(app, n).toContain(n);
  });

  it("each <img> declares its crop's size at 1x (the PNG is shot at 2x), so the page reserves the right box", () => {
    for (const img of landingImages()) {
      const png = join(APP, "public/landing", `${img.name}.png`);
      expect(existsSync(png), png).toBe(true);
      expect(pngSize(png), `${img.file}: ${img.name}`).toEqual([img.width * 2, img.height * 2]);
    }
  });
});

describe("the sample note on the sample verify page (carry 9b item 3)", () => {
  it("is ink on the neutral well with ink underlined links (petrol is not for links in the app)", () => {
    const verify = read("src/styles/verify.css");
    const note = /\.sample-note \{[^}]*\}/.exec(verify)?.[0] ?? "";
    const links = /\.sample-links a \{[^}]*\}/.exec(verify)?.[0] ?? "";
    expect(note).toMatch(/background: var\(--well\)/);
    expect(note).not.toMatch(/brand-tint|--accent/);
    expect(links).toMatch(/color: var\(--ink\)/);
    expect(links).toMatch(/text-decoration: underline/);
    expect(links).not.toMatch(/--accent/);
  });
});

describe("docs describe v3 (carry 9b items 2 and 6)", () => {
  it("DEVELOPING.md names the screenshot specs that exist, never the deleted ones", () => {
    const dev = read("DEVELOPING.md");
    expect(dev).not.toMatch(/<name>-screenshots|SHOTS_PREFIX|U4_PFX|U4_ONLY|U6_ONLY|U2_NO_SEAL|f4-screenshots/);
    expect(dev).toContain("e2e/final-screenshots.spec.ts");
    expect(dev).toContain("e2e/v3-shots.spec.ts");
    expect(dev).toContain("e2e/landing-crops.spec.ts");
    for (const m of dev.matchAll(/e2e\/([\w.-]+\.spec\.ts)/g)) expect(existsSync(join(APP, "e2e", m[1])), m[1]).toBe(true);
  });

  it("the README shows the three v3 frames and links the sample seal with its files to drop", () => {
    const readme = read("README.md");
    for (const f of ["docs/landing.png", "docs/check-mismatch.png", "docs/verify-tampered.png"]) {
      expect(readme).toContain(`](${f})`);
      expect(existsSync(join(APP, f)), f).toBe(true);
    }
    expect(readme).toContain(`https://hourseal.vercel.app/verify/${SAMPLE_VERIFY_ID}`);
    expect(readme).toMatch(/drop (?:its|the) two files/i);
    // the v2 seal and ribbon are gone from the product, so from its description too
    expect(readme).not.toMatch(/guil[l]oche|ros[e]tte|demo ribbon/i);
    // R1: the user-facing name is "sample case"
    expect(readme).not.toMatch(/demo case/i);
  });
});
