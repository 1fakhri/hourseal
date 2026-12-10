// Test-only layout measures for U6 (what the browser draws, not the class list): a box on the first screen, buttons
// whose words fit, the lines a value wraps into, how centred a line is, and whether one box holds another.
import type { Locator, Page } from "@playwright/test";

export type Box = { top: number; bottom: number; left: number; right: number; height: number; width: number };

/** The first visible element of `loc`, its box in the viewport and the viewport's height. */
export async function viewBox(loc: Locator): Promise<Box & { vh: number; vw: number; text: string }> {
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (!(await el.isVisible())) continue;
    return el.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
        height: Math.round(r.height),
        width: Math.round(r.width),
        vh: window.innerHeight,
        vw: document.documentElement.clientWidth,
        text: (e.textContent ?? "").trim(),
      };
    });
  }
  throw new Error(`nothing visible for ${loc}`);
}

/** Every visible element of `loc`, as viewBox gives one. */
export async function viewBoxes(loc: Locator) {
  const out: Awaited<ReturnType<typeof viewBox>>[] = [];
  for (let i = 0; i < (await loc.count()); i++) if (await loc.nth(i).isVisible()) out.push(await viewBox(loc.nth(i)));
  return out;
}

export const inViewport = (b: Box & { vh: number; vw: number }) => b.top >= 0 && b.bottom <= b.vh && b.left >= 0 && b.right <= b.vw;

/** Every visible button in `scope` whose words run past its own box, or whose box runs past its group's. */
export async function overflowingButtons(scope: Locator) {
  return scope.evaluate((root) =>
    [...root.querySelectorAll("button")]
      .filter((b) => b.checkVisibility())
      .map((b) => {
        const r = b.getBoundingClientRect();
        const g = (b.closest('[role="group"]') ?? b.parentElement!).getBoundingClientRect();
        return {
          text: (b.textContent ?? "").trim(),
          scroll: b.scrollWidth,
          client: b.clientWidth,
          pastGroup: r.right > g.right + 0.5 || r.left < g.left - 0.5,
        };
      })
      .filter((x) => x.scroll > x.client || x.pastGroup),
  );
}

/** The text of each line `el` is drawn in (each character's box, grouped by line). */
export async function linesOf(loc: Locator): Promise<string[]> {
  return loc.evaluate((el) => {
    const lines: { top: number; bottom: number; text: string }[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent ?? "";
      for (let i = 0; i < t.length; i++) {
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const r = [...range.getClientRects()].find((x) => x.width > 0 || x.height > 0);
        if (!r) continue;
        const mid = (r.top + r.bottom) / 2;
        let line = lines.find((l) => mid > l.top && mid < l.bottom);
        if (!line) lines.push((line = { top: r.top, bottom: r.bottom, text: "" }));
        line.text += t[i];
      }
    }
    return lines.sort((a, b) => a.top - b.top).map((l) => l.text);
  });
}

/** Lines of `loc` (visible elements only) that hold a single non-space character. */
export async function orphans(loc: Locator): Promise<{ value: string; lines: string[] }[]> {
  const out: { value: string; lines: string[] }[] = [];
  for (let i = 0; i < (await loc.count()); i++) {
    const el = loc.nth(i);
    if (!(await el.isVisible())) continue;
    const lines = await linesOf(el);
    if (lines.some((l) => l.trim().length === 1)) out.push({ value: lines.join(""), lines });
  }
  return out;
}

/**
 * How far from centred `loc`'s drawing is (icons included), inside its content box: |space on the left − space on the
 * right|, the largest of (a) each line of text (with an icon drawn on it) and (b) everything together. An icon at the
 * left edge of centred text fails both: the words are centred in the space beside it, and the whole leans left.
 */
export async function offCentre(loc: Locator): Promise<number> {
  return loc.evaluate((el) => {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const left = box.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const right = box.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
    const text: DOMRect[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.textContent ?? "").trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) text.push(r);
    }
    const icons = [...el.querySelectorAll("svg")].map((s) => s.getBoundingClientRect());
    const lines: { top: number; bottom: number; l: number; r: number }[] = [];
    for (const p of text) {
      const mid = (p.top + p.bottom) / 2;
      const line = lines.find((x) => mid > x.top && mid < x.bottom);
      if (line) {
        line.l = Math.min(line.l, p.left);
        line.r = Math.max(line.r, p.right);
      } else lines.push({ top: p.top, bottom: p.bottom, l: p.left, r: p.right });
    }
    // an icon belongs to the line its middle is on
    for (const i of icons) {
      const mid = (i.top + i.bottom) / 2;
      const line = lines.find((x) => mid >= x.top && mid <= x.bottom);
      if (line) {
        line.l = Math.min(line.l, i.left);
        line.r = Math.max(line.r, i.right);
      }
    }
    const all = [...text, ...icons];
    const ul = Math.min(...all.map((x) => x.left));
    const ur = Math.max(...all.map((x) => x.right));
    const off = (l: number, r: number) => Math.abs(l - left - (right - r));
    return Math.round(Math.max(off(ul, ur), ...lines.map((x) => off(x.l, x.r))));
  });
}

export async function scrollTop(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(200);
}
