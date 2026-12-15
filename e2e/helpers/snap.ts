// Framing a viewport shot so nothing reads as cut (shared by final-screenshots.spec and landing-crops.spec): the
// smallest scroll nudge after which no line of text, control, rule or sticky block is cut by the sticky chrome at the
// top (the top bar, the phone's step line) or by the action bar at the foot.
import type { Page } from "@playwright/test";

/**
 * What the sticky chrome's bottom edge (the top bar, and on a phone the step line under it) would cut if the page were
 * scrolled `d` px further (R5 review I1), on line boxes, never glyph boxes (a glyph box can be taller than its line, so
 * glyph boxes of adjacent lines overlap):
 * - a text line whose line box straddles the edge;
 * - a control (button, tab, field) that straddles it or starts within 8 px under it;
 * - a true rule (a top border with no side borders, or an hr) on the edge or within 24 px under it (it reads as a
 *   second header rule; one hidden behind the chrome's own rule is fine, R6 review m1);
 * - a sticky block (the rail, the case file) the edge cuts: sticky content is pinned only while it is stuck. Past the
 *   end of its sticky range it moves with the page, so its position is modelled for each offset, and it must be whole
 *   or gone (R6 review I1). Content inside fixed things and stuck blocks never moves with the scroll and is left out.
 * Text a scroll pane clips is measured as the pane shows it.
 */
export const SNAP_PROBE = () => {
  const chrome = [...document.querySelectorAll<HTMLElement>("header, .mstep")].filter((e) => e.checkVisibility() && getComputedStyle(e).position === "sticky");
  // the screen's content, not only <main>: on a phone the "Case details" disclosure sits above it
  const main = document.body;
  if (!chrome.length) return null;
  const y0 = window.scrollY;
  type Box = { top: number; bottom: number; what: string };
  // a top-sticky block: its natural place, the end of its range (its parent's content box) and where it sticks
  type Sticky = { nat: number; end: number; h: number; stick: number; what: string };
  const stickies: Sticky[] = [];
  const inPane = (el: Element): boolean => {
    for (let a = el.parentElement; a && a !== main; a = a.parentElement) {
      const o = getComputedStyle(a).overflowY;
      if (o === "auto" || o === "scroll") return true;
    }
    return false;
  };
  const pinned = new WeakMap<Element, boolean>();
  const isPinned = (el: Element | null): boolean => {
    if (!el || el === main) return false;
    if (pinned.has(el)) return pinned.get(el)!;
    const cs = getComputedStyle(el);
    const pos = cs.position;
    // a sticky block inside a scroll pane (the chat's head) sticks within the pane and moves with the page
    const pageSticky = pos === "sticky" && !inPane(el);
    let v = pos === "fixed" || pageSticky || isPinned(el.parentElement);
    if (pageSticky && cs.top !== "auto" && el.checkVisibility() && el.parentElement) {
      // its subtree is measured as one block for every offset (cutsAt), never line by line
      const r = el.getBoundingClientRect();
      const was = (el as HTMLElement).style.position;
      (el as HTMLElement).style.position = "static";
      const nat = el.getBoundingClientRect().top + y0;
      (el as HTMLElement).style.position = was;
      const pr = el.parentElement.getBoundingClientRect();
      const pcs = getComputedStyle(el.parentElement);
      const end = pr.bottom - parseFloat(pcs.paddingBottom) - parseFloat(pcs.borderBottomWidth) + y0;
      if (r.height > 0) stickies.push({ nat, end, h: r.height, stick: parseFloat(cs.top), what: `sticky <${el.tagName.toLowerCase()}.${el.className}>`.slice(0, 60) });
      v = true;
    }
    pinned.set(el, v);
    return v;
  };
  const clipOf = new WeakMap<Element, DOMRect | null>();
  const clip = (el: Element | null): DOMRect | null => {
    if (!el || el === main) return null;
    if (clipOf.has(el)) return clipOf.get(el)!;
    const cs = getComputedStyle(el);
    const v = cs.overflowY !== "visible" || cs.overflowX !== "visible" ? el.getBoundingClientRect() : clip(el.parentElement);
    clipOf.set(el, v);
    return v;
  };
  const lines: Box[] = [];
  // the short blocks of text (a paragraph, a list item): preferably whole or wholly under the action bar, so no
  // sentence stops at the bar mid-way ("…which one you chose and")
  const blocks: Box[] = [];
  const seen = new WeakSet<Element>();
  const controls: Box[] = [];
  const rules: Box[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent?.trim() || !el?.checkVisibility() || isPinned(el)) continue;
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === "normal" ? fs * 1.2 : parseFloat(cs.lineHeight);
    const c = clip(el);
    let b: Element | null = el;
    while (b && b !== main && getComputedStyle(b).display.startsWith("inline")) b = b.parentElement;
    if (b && b !== main && !c && !seen.has(b)) {
      seen.add(b);
      const br = b.getBoundingClientRect();
      if (br.height > 0 && br.height <= 200) blocks.push({ top: br.top + y0, bottom: br.bottom + y0, what: (b.textContent ?? "").trim().slice(0, 40) });
    }
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const mid = (r.top + r.bottom) / 2;
      let top = mid - lh / 2;
      let bottom = mid + lh / 2;
      if (c) {
        top = Math.max(top, c.top);
        bottom = Math.min(bottom, c.bottom);
        if (bottom - top < 2) continue;
      }
      lines.push({ top: top + y0, bottom: bottom + y0, what: n.textContent.trim().slice(0, 40) });
    }
  }
  for (const el of main.querySelectorAll<HTMLElement>('button, a.btn, [role="tab"], nav a, .tabs > *, label:has(input), input:not([type="hidden"]), select, textarea')) {
    if (!el.checkVisibility() || isPinned(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0) controls.push({ top: r.top + y0, bottom: r.bottom + y0, what: `control "${(el.textContent ?? "").trim().slice(0, 30)}"` });
  }
  for (const el of main.querySelectorAll<HTMLElement>("*")) {
    const cs = getComputedStyle(el);
    const sides = !(parseFloat(cs.borderLeftWidth) > 0) && !(parseFloat(cs.borderRightWidth) > 0);
    const top = el.tagName === "HR" || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none" && sides);
    // a bottom rule too (a tab list's line): it reads as a second rule under the chrome the same way
    const bottom = parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomStyle !== "none" && sides;
    if ((!top && !bottom) || !el.checkVisibility() || isPinned(el)) continue;
    const r = el.getBoundingClientRect();
    const what = `rule <${el.tagName.toLowerCase()}.${el.className}>`.slice(0, 60);
    if (r.width < 120) continue;
    if (top) rules.push({ top: r.top + y0, bottom: r.top + y0 + 1, what });
    if (bottom) rules.push({ top: r.bottom - 1 + y0, bottom: r.bottom + y0, what });
  }
  for (const el of main.querySelectorAll<HTMLElement>("*")) isPinned(el); // every sticky block, even an empty-text one
  const edge0 = Math.max(...chrome.map((e) => e.getBoundingClientRect().bottom)) + y0;
  // the bottom edge: the top of a bottom-pinned bar (the action bar), else the viewport's foot
  const bars = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => {
    const cs = getComputedStyle(e);
    return (cs.position === "sticky" || cs.position === "fixed") && cs.bottom !== "auto" && e.checkVisibility() && e.getBoundingClientRect().height > 0;
  });
  const foot0 = Math.min(window.innerHeight, ...bars.map((e) => e.getBoundingClientRect().top)) + y0;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  // the screen's headings: a paragraph is never worth scrolling one away (id-09 at 390 lost "Check the numbers")
  const heads = [...main.querySelectorAll<HTMLElement>("h1")].filter((h) => h.checkVisibility() && !isPinned(h)).map((h) => h.getBoundingClientRect().top + y0);
  return { y0, edge0, foot0, max, lines, blocks, heads, controls, rules, stickies };
};
type Probe = NonNullable<ReturnType<typeof SNAP_PROBE>>;
/** What the edge cuts at scroll offset `d` from the probe's (empty: nothing). */
export function cutsAt(p: Probe, d: number, prefer = false): string[] {
  const e = p.edge0 + d;
  const out: string[] = [];
  for (const l of p.lines) if (l.top < e - 0.5 && l.bottom > e + 0.5) out.push(`text "${l.what}" cut`);
  // a control just above the edge counts too: its underline (a tab's) can show below it
  for (const c of p.controls) if (c.top < e + 8 && c.bottom > e - 4) out.push(`${c.what} under the edge`);
  // the foot: no text line or control cut by the action bar (or the viewport's foot)
  const f = p.foot0 + d;
  for (const l of p.lines) if (l.top < f - 0.5 && l.bottom > f + 0.5) out.push(`text "${l.what}" cut at the foot`);
  for (const c of p.controls) if (c.top < f - 0.5 && c.bottom > f + 0.5) out.push(`${c.what} cut at the foot`);
  if (prefer) {
    for (const b of p.blocks) if (b.top < f - 0.5 && b.bottom > f + 0.5) out.push(`block "${b.what}" runs under the foot`);
    for (const h of p.heads) if (h >= p.edge0 - 0.5 && h < e - 0.5) out.push("the heading scrolled away");
  }
  for (const r of p.rules) if (r.top > e - 0.75 && r.top < e + 24) out.push(`${r.what} under the edge`);
  // a sticky block at scroll y: stuck at `stick` px from the top, never above its natural place, never past its range
  const y = p.y0 + d;
  for (const s of p.stickies) {
    const top = Math.max(s.nat, Math.min(y + s.stick, s.end - s.h));
    if (top < e - 0.5 && top + s.h > e + 0.5) out.push(`${s.what} cut`);
  }
  return out;
}
/**
 * A frame shows nothing cut under the sticky chrome or at its foot (the action bar, or the viewport's foot): the
 * smallest scroll nudge (up to 320 px either way, up first on a tie; a rail at the end of its range needs about 250)
 * after which nothing is cut (cutsAt), and, where one exists, no short paragraph runs on under the action bar.
 */
export const snap = async (page: Page) => {
  const p = await page.evaluate(SNAP_PROBE);
  if (!p) return;
  // first with every short paragraph whole at the foot too, then (a page where that cannot be) the hard rules alone
  for (const prefer of [true, false])
    // (a paragraph is worth a small nudge only: never one that scrolls a screen's heading away)
    for (let k = 0; k <= (prefer ? 120 : 320); k++) {
      for (const d of k ? [-k, k] : [0]) {
        if (p.y0 + d < 0 || p.y0 + d > p.max) continue;
        if (!cutsAt(p, d, prefer).length) {
          if (d) await page.evaluate((d) => window.scrollBy({ top: d, behavior: "instant" }), d);
          return;
        }
      }
    }
};
/** The frame as shot: anything the chrome's edge or the foot cuts (fails the spec, softly, so every frame is still shot). */
export async function edgeCuts(page: Page): Promise<string[]> {
  const p = await page.evaluate(SNAP_PROBE);
  return p ? cutsAt(p, 0) : [];
}
