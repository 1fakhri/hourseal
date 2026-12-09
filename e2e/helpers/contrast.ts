// Computed-style contrast sweep (axe alone isn't enough: it skips text over gradients and some overlaps).
// For every visible element with its own text, finds the effective background by walking up the ancestors
// (solid colours composited for alpha; for a gradient background every colour stop is checked and the worst
// one counts), then applies WCAG AA: 4.5:1 for normal text, 3:1 for large text (>= 24 px, or >= 18.66 px bold).
// Also checks the borders of form controls and radio tiles against their background (non-text contrast, 3:1).
import type { Page } from "@playwright/test";

export async function contrastFailures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];
    const parse = (s: string): RGBA[] =>
      [...s.matchAll(/rgba?\(([^)]+)\)/g)].map((m) => {
        const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
      });
    // Any single CSS colour (oklab(), color-mix() results, ...) to RGBA through a 1x1 canvas.
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const one = (s: string): RGBA | undefined => {
      if (!s || s === "transparent") return [0, 0, 0, 0];
      const direct = parse(s);
      if (direct.length === 1 && /^rgba?\(/.test(s.trim())) return direct[0];
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = s;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: RGBA, under: RGBA): RGBA => {
      const a = top[3];
      return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
    };
    const lum = ([r, g, b]: RGBA) => {
      const f = (v: number) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: RGBA, b: RGBA) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };

    /** Every background colour the element can sit on (several for a gradient). */
    const backgrounds = (start: Element): RGBA[] => {
      const layers: RGBA[][] = [];
      for (let el: Element | null = start; el; el = el.parentElement) {
        const cs = getComputedStyle(el);
        const img = cs.backgroundImage.includes("gradient") ? parse(cs.backgroundImage) : [];
        const col = one(cs.backgroundColor);
        if (img.length) layers.push(img);
        if (col && col[3] > 0) layers.push([col]);
        if (col && col[3] >= 1) break;
      }
      let result: RGBA[] = [[255, 255, 255, 1]];
      for (const layer of layers.reverse()) result = layer.flatMap((c) => result.map((u) => over(c, u)));
      return result;
    };

    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      // inside a closed <details> the content keeps its box but is not rendered (content-visibility: hidden)
      if (!el.checkVisibility()) return false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
        if (cs.clipPath === "inset(50%)" || (cs.position === "absolute" && cs.clip === "rect(0px, 0px, 0px, 0px)")) return false;
      }
      return true;
    };

    const fails: string[] = [];
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} "${(el.textContent ?? "").trim().slice(0, 40)}"`;

    for (const el of document.querySelectorAll("body *")) {
      if (["SCRIPT", "STYLE", "NOSCRIPT", "svg", "path"].includes(el.tagName)) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (!ownText || !visible(el)) continue;
      if ((el as HTMLButtonElement).disabled || el.closest("[disabled]")) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      const weight = Number(cs.fontWeight) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const need = large ? 3 : 4.5;
      const bgs = backgrounds(el);
      const fg = one(cs.color)!;
      const worst = Math.min(...bgs.map((b) => ratio(over(fg, b), b)));
      if (worst < need - 0.005) fails.push(`${describe(el)}: ${worst.toFixed(2)} < ${need}`);
    }

    for (const el of document.querySelectorAll("input:not([type=radio]):not([type=checkbox]), select, textarea, [data-control-border]")) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const border = one(cs.borderTopColor)!;
      const bgs = backgrounds(el.parentElement ?? el);
      const worst = Math.min(...bgs.map((b) => ratio(over(border, b), b)));
      if (parseFloat(cs.borderTopWidth) > 0 && worst < 3 - 0.005) fails.push(`border of ${describe(el)}: ${worst.toFixed(2)} < 3`);
    }
    return fails;
  });
}

/** Actions whose hit area is under 48 px high (or wide), except links inside a sentence. */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("a[href], button, summary, [role=button], label:has(input[type=radio]), label:has(input[type=checkbox])")) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || !el.checkVisibility() || cs.visibility === "hidden" || el.closest("[hidden],[aria-hidden=true],nextjs-portal")) continue;
      if (cs.display === "inline" && el.closest("p, li")) continue; // a link inside a sentence
      if (el.classList.contains("sr-only") || cs.position === "absolute" && r.width <= 1) continue;
      if (r.height < 47.5 || r.width < 47.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** Text in a list row that paints under one of that row's own actions (a value running under its icons). */
export async function textUnderActions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const visible = (el: Element) => (el as HTMLElement).checkVisibility?.() !== false && !el.closest("[hidden],[aria-hidden=true],.sr-only");
    for (const li of document.querySelectorAll("main li")) {
      // what an action paints: its box when it has a fill or a border, else its icon and words (a 48 px hit area
      // may overlap plain text on purpose)
      const painted = (a: Element): DOMRect[] => {
        const cs = getComputedStyle(a);
        if (cs.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(cs.borderTopWidth) > 0) return [a.getBoundingClientRect()];
        const out: DOMRect[] = [...a.querySelectorAll("svg")].map((x) => x.getBoundingClientRect());
        const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.textContent!.trim() || n.parentElement!.closest(".sr-only")) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          out.push(...r.getClientRects());
        }
        return out;
      };
      const actions = [...li.querySelectorAll("button, a[href], [role=button]")].filter(visible).flatMap(painted);
      if (!actions.length) continue;
      const walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement!;
        if (!n.textContent!.trim() || !visible(el) || el.closest("button, a[href], [role=button]")) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const t of range.getClientRects()) {
          const hit = actions.find((a) => Math.min(t.right, a.right) - Math.max(t.left, a.left) > 2 && Math.min(t.bottom, a.bottom) - Math.max(t.top, a.top) > 2);
          if (hit) {
            out.push(`"${n.textContent!.trim().slice(0, 30)}" under an action`);
            break;
          }
        }
      }
    }
    return out;
  });
}
