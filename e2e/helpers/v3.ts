// The v3 checks every rebuilt screen passes (plan-v3 "Acceptance procedure" step 7): axe, the contrast sweep, no green
// in HourSeal's own UI (ruling: a seal that holds is petrol, with a check and words), no tabular figures anywhere, and
// at phone width every target at least 48 px (ruling R8). Each failure names the screen it was found on.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { contrastFailures, smallTargets } from "./contrast";

/** Visible elements outside an artefact ([data-artefact]: the depicted receipt or chat) painted in a green. */
export async function greenInOwnUi(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (s: string) => {
      const m = /rgba?\(([^)]+)\)/.exec(s);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const hsl = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const [R, G, B] = [r / 255, g / 255, b / 255];
      const max = Math.max(R, G, B);
      const min = Math.min(R, G, B);
      const l = (max + min) / 2;
      const d = max - min;
      if (!d) return { h: 0, s: 0 };
      const s = d / (1 - Math.abs(2 * l - 1));
      const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      return { h: (h * 60 + 360) % 360, s };
    };
    const green = (v: string) => {
      const c = parse(v);
      if (!c || c.a <= 0.2) return false;
      const { h, s } = hsl(c);
      return h >= 75 && h <= 170 && s > 0.25;
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement | SVGElement>("body *")) {
      if (el.closest("[data-artefact], nextjs-portal, script, style")) continue;
      if (!(el as HTMLElement).checkVisibility?.()) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      const props: Array<[string, string]> = [
        ["color", el.textContent?.trim() ? cs.color : ""],
        ["background-color", cs.backgroundColor],
        ["border-color", parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : ""],
        ["fill", el instanceof SVGElement ? cs.fill : ""],
        ["stroke", el instanceof SVGElement && cs.stroke !== "none" ? cs.stroke : ""],
      ];
      for (const [p, v] of props)
        if (v && green(v)) out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""} "${(el.textContent ?? "").trim().slice(0, 30)}" ${p} ${v}`);
    }
    return out;
  });
}

/** Elements whose figures are tabular (Mona Sans's tabular set is a slashed-zero mono: never). */
export async function tnumUsed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const cs = getComputedStyle(el);
      if (cs.fontVariantNumeric.includes("tabular-nums") || cs.fontFeatureSettings.includes("tnum"))
        out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${(el.textContent ?? "").trim().slice(0, 30)}"`);
    }
    return out;
  });
}

/**
 * Content in `main` that the sticky chrome covers once brought into view: every visible button, link, input, radio and
 * h1-h3, scrolled into view (block "nearest", as the browser does for focus) must clear the top bar, the phone's step
 * line and the action bar. Also the end of `main`, scrolled to the bottom, must end above the action bar.
 */
export async function coveredByBars(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const bars = () =>
      [...document.querySelectorAll<HTMLElement>(".topbar, .mstep, .actionbar")]
        .filter((b) => b.checkVisibility())
        .map((b) => ({ name: b.className.split(" ")[0], r: b.getBoundingClientRect() }));
    const main = document.querySelector("main");
    if (!main) return ["no main"];
    const els = [...main.querySelectorAll<HTMLElement>("button, a[href], input, [role=radio], h1, h2, h3")].filter(
      (el) => el.checkVisibility() && el.getBoundingClientRect().height > 0 && !el.closest("[aria-hidden=true], .sr-only, dialog:not([open])"),
    );
    for (const el of els) {
      // an input drawn as a radio tile is hidden itself: its tile is what is seen
      const target = el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox") ? (el.closest("label") ?? el) : el;
      if (target.getBoundingClientRect().width <= 1) continue;
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
      await frame();
      const r = target.getBoundingClientRect();
      for (const b of bars()) {
        const overlap = Math.min(r.bottom, b.r.bottom) - Math.max(r.top, b.r.top);
        if (overlap > 1 && r.right > b.r.left && r.left < b.r.right)
          out.push(`${target.tagName.toLowerCase()} "${(target.getAttribute("aria-label") || target.textContent || "").trim().slice(0, 40)}" under .${b.name}`);
      }
    }
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    await frame();
    const last = main.lastElementChild as HTMLElement | null;
    const bar = document.querySelector<HTMLElement>(".actionbar");
    if (last && bar?.checkVisibility() && last.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1) out.push("the end of main is under .actionbar");
    window.scrollTo({ top: 0, behavior: "instant" });
    return out;
  });
}

/** Every v3 check, each naming `label` in its failure. */
export async function v3Audit(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    `${label}: axe`,
  ).toEqual([]);
  expect(await contrastFailures(page), `${label}: contrast`).toEqual([]);
  expect(await greenInOwnUi(page), `${label}: green in HourSeal's own UI`).toEqual([]);
  expect(await tnumUsed(page), `${label}: tabular figures`).toEqual([]);
  const width = page.viewportSize()?.width ?? 0;
  if (width <= 390) expect(await smallTargets(page), `${label}: targets under 48 px`).toEqual([]);
  // a sample case says so at every width (ruling R1; V3 final fix F3): the shown top bar's "Sample case" tag is on screen
  const tag = await page.evaluate(() => {
    const bar = [...document.querySelectorAll<HTMLElement>(".topbar")].find((b) => b.checkVisibility());
    const t = bar?.querySelector<HTMLElement>(".sample-tag");
    return t ? t.checkVisibility() && t.getBoundingClientRect().width > 0 : null;
  });
  if (tag !== null) expect(tag, `${label}: the Sample case tag shows`).toBe(true);
}
