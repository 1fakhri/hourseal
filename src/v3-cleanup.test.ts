import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// V3 Task 9a: v2 is gone (brief step 4) and the carried polish items stay fixed. Source checks over src/ and e2e/, as
// styles.test.ts does for tabular figures. Each names the offending file and line. The removed names are written with a
// character class ("ph[o]sphor") so this file never matches the brief's own removal grep.
const SRC = import.meta.dirname;
const APP = join(SRC, "..");
const SELF = "src/v3-cleanup.test.ts";
const read = (p: string) => readFileSync(join(APP, p), "utf8");

function files(dir: string, re = /\.(css|tsx?|mjs)$/): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return d.name === "__fixtures__" || d.name === "node_modules" ? [] : files(p, re);
    return re.test(d.name) ? [p] : [];
  });
}

/** Every line under `dirs` matching `re`, as "path:line: text" (this file left out). */
function offenders(re: RegExp, dirs = ["src", "e2e"], skip: (rel: string) => boolean = () => false): string[] {
  const out: string[] = [];
  for (const dir of dirs)
    for (const f of files(join(APP, dir))) {
      const rel = relative(APP, f).replaceAll("\\", "/");
      if (rel === SELF || skip(rel)) continue;
      read(rel)
        .split("\n")
        .forEach((line, i) => {
          if (re.test(line)) out.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
  return out;
}

const css = () => files(join(SRC, "styles"), /\.css$/).concat(join(SRC, "app/globals.css"));
/** The block of the first rule whose selector line matches `sel` (to its closing brace at the same indent). */
function rule(text: string, sel: RegExp): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => sel.test(l) && l.trimEnd().endsWith("{"));
  if (at < 0) return "";
  const indent = /^\s*/.exec(lines[at])![0];
  const end = lines.findIndex((l, i) => i > at && l === `${indent}}`);
  return lines.slice(at, end + 1).join("\n");
}

describe("v2 is removed (brief step 4)", () => {
  it("the removal grep finds nothing in src and e2e", () => {
    // e2e/final-screenshots.spec.ts is ported in Task 9b (it still names v2's face in a comment)
    expect(
      offenders(/ph[o]sphor|An[e]k|Mu[k]ta|Source[_]Serif|Ka[l]am|Rob[o]to|guil[l]oche|--gr[o]und|ros[e]tte/, ["src", "e2e"], (rel) => rel === "e2e/final-screenshots.spec.ts"),
    ).toEqual([]);
  });

  it("no Tailwind large-screen variant and no 1080 breakpoint", () => {
    expect(offenders(/(^|[\s"'`{(])l[g]:/, ["src"])).toEqual([]);
    expect(read("src/app/globals.css")).not.toMatch(/--breakpoint-lg/);
  });

  it("globals.css has no v2 alias block and no v2 rules", () => {
    const g = read("src/app/globals.css");
    expect(g).not.toMatch(/v2 aliases/);
    for (const name of ["--ok", "--needs", "--display", "--serif", "--pay", "--hand", "--band", "--thermal", "--sheet-rule", "--chatf", "--pad", "--gut", "--content-max", "--overlay-shadow"])
      expect(g, name).not.toMatch(new RegExp(`${name}:`));
    for (const sel of [".hs-grid", ".ai-count", ".rail-seal-line", ".gh-fill"]) expect(g, sel).not.toContain(sel);
  });

  it("no utility or variable from the alias block is still used", () => {
    expect(
      offenders(/\b(?:text|bg|border|fill|stroke)-(?:ground|brand|ok|needs|guil[l]oche|disabled|disabled-ink|thermal|sheet-rule)\b|\btext-(?:small|body|h1|h2)\b|\bfont-(?:display|serif|pay|chat|hand)\b|var\(--(?:ground|brand|ok|needs|display|serif|pay|hand|guil[l]oche|band|white|disabled|disabled-ink|thermal|sheet-rule|bubble-shadow|overlay-shadow|chatf|pad|gut|content-max)\)/, ["src"], (rel) => /\.test\.tsx?$/.test(rel)),
    ).toEqual([]);
  });

  it("the v2 icon package is uninstalled", () => {
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain(["@pho", "sphor-icons/react"].join(""));
  });

  it("the v2 parts and the v2 screenshot specs are deleted", () => {
    for (const f of [
      "src/components/shell/Container.tsx",
      "src/components/shell/SiteHeader.tsx",
      "src/ui/StatusBadge.tsx",
      "src/ui/Panel.tsx",
      "src/ui/Copyable.tsx",
      "e2e/p1-screenshots.spec.ts",
      "e2e/p2-screenshots.spec.ts",
      "e2e/s2-screenshots.spec.ts",
      "e2e/s2b-screenshots.spec.ts",
      "e2e/u2-screenshots.spec.ts",
      "e2e/u4-screenshots.spec.ts",
      "e2e/f4-screenshots.spec.ts",
      "e2e/f5-screenshots.spec.ts",
      "e2e/core-screenshots.spec.ts",
      "e2e/app-screenshots.spec.ts",
    ])
      expect(existsSync(join(APP, f)), f).toBe(false);
    // kept: 9b ports it
    expect(existsSync(join(APP, "e2e/final-screenshots.spec.ts"))).toBe(true);
  });
});

describe("carried polish items (task-9-carry 9a)", () => {
  it("7: no dead props or rules (CaseFrame heroClock/flow, StepHeader at, .st.now)", () => {
    const frame = read("src/components/case/CaseFrame.tsx");
    expect(frame).not.toMatch(/heroClock|flow\?:/);
    expect(read("src/components/case/step.tsx")).not.toMatch(/\bat: StepPath/);
    expect(offenders(/\bat="(?:evidence|review|report|pack)"/, ["src/app"])).toEqual([]);
    expect(read("src/styles/home.css")).not.toContain(".st.now");
  });

  it("8: StepRail no longer reaches into the Check screen's parts for fmtNodes", () => {
    expect(read("src/components/case/StepRail.tsx")).not.toMatch(/components\/review/);
    expect(offenders(/import \{[^}]*\bfmtNodes\b[^}]*\} from "@\/components\/review\/Beats"/, ["src"])).toEqual([]);
  });

  it("9: the landing's generic class names are scoped (no bare .section, .dot, .shot, .avatar, .a4, .footer, .who)", () => {
    const bad = read("src/styles/landing.css")
      .split("\n")
      .map((l, i) => [l, i + 1] as const)
      .filter(([l]) => /[{,]\s*$/.test(l) && /(?:^|,|(?<!:not)\()\s*\.(?:section|dot|shot|avatar|a4|footer|who)(?![\w-])/.test(l))
      .map(([l, n]) => `landing.css:${n}: ${l.trim()}`);
    expect(bad).toEqual([]);
  });

  it("11: the .lbl chip is declared once, in base.css", () => {
    const decl = css().flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .filter((l) => /\.lbl\s*[{,]\s*$/.test(l))
        .map((l) => `${relative(SRC, f)}: ${l.trim()}`),
    );
    expect(decl).toEqual([expect.stringMatching(/^styles[\\/]base\.css: \.lbl \{$/)]);
  });

  it("12: no hard-coded colours where a token exists", () => {
    const evidence = read("src/styles/evidence.css");
    const verify = read("src/styles/verify.css");
    expect(rule(evidence, /^\s*\.drop \{/)).not.toMatch(/#fff/i);
    for (const m of verify.matchAll(/\.verdict-mark \{[^}]*\}/g)) expect(m[0]).not.toMatch(/#fff/i);
    expect(offenders(/#f0c4bf/i, ["src/styles", "src/components", "src/app"], (rel) => rel === "src/app/globals.css")).toEqual([]);
    expect(read("src/components/case/GoldenHourDial.tsx")).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it("13: the row dot (.status i) lives in base.css, shared by verify and cases", () => {
    expect(read("src/styles/base.css")).toMatch(/\n\s*\.status i \{/);
    expect(read("src/styles/public.css")).not.toMatch(/\n\s*\.status i \{/);
  });

  it("14: no console.log in the report spec", () => {
    expect(read("e2e/report.spec.ts")).not.toMatch(/console\.log/);
  });

  it("15: one IndexedDB helper, the database named from src (no hard-coded name in the specs)", () => {
    expect(offenders(/goldenhour/, ["e2e"], (rel) => rel === "e2e/final-screenshots.spec.ts")).toEqual([]);
    expect(read("e2e/helpers/idb.ts")).toMatch(/from "\.\.\/\.\.\/src\/lib\/store\/schema"/);
  });
});
