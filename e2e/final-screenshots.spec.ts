// Final pitch frames from PRODUCTION (https://hourseal.vercel.app), one full run per sample case (India, Indonesia), at
// 1440x900 and 390x844 (viewport frames, plus "-full" full-page frames where a screen scrolls). Also writes
// flow-raw.json, the on-screen text of each frame, for the flow log. Only runs with FINAL=1, one worker, with a config
// that has no webServer and no globalSetup (production is captured, never a local server):
// `FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts --workers=1` (`-g India|Indonesia`
// runs one country; FINAL_BASE points it at another server, FINAL_OUT at another folder). Mind the Gemini free tier
// (about 20 requests a day per model: one extraction per country per run) and the seal limiter (10 per session, 30 an
// hour per IP: one seal per country per run). These two seals are the only production seals any spec makes.
// What the app shows is recorded, not enforced: checks on the app's content are soft (expect.soft), so one finding
// never costs the rest of a run (and its Gemini extraction). Only the walk's own navigation is hard.
// The v3 screens (plan-v3 Task 9 step 5):
// - Earlier screens stay in the DOM, hidden (cacheComponents): every locator is a visible one, and the page's <main> is
//   the visible one.
// - Check is one question per page (`?q=mismatch|numbers|who`); its answers and the screen's primary live in the sticky
//   action bar (ActionBar: Continue, "Yes, these match my receipt", "Make my report", "Seal my evidence pack").
// - The case file sits beside the content at 1440 and folds into "Case details" below 1180.
// - Depicted third-party artefacts (the receipt, the WhatsApp chat) carry [data-artefact]; green appears only inside
//   them. Each frame records whether any green is drawn outside one (soft).
// - The sticky chrome a scrolled frame snaps under is the top bar, plus the step line on a phone (.mstep).
// Framing: the mouse is moved off the page before every shot (no hover tint); a full-page frame first scrolls the page
// through (every shot that fades in on entering the view is drawn), then draws bottom-pinned bars (the action bar) in
// their place in the flow; every frame waits for every finite animation (a pen ring, a seal) to finish; and a scrolled
// frame snaps so nothing is cut under the sticky chrome (a rule just under it moves under its own rule, a line of text
// cut by it shows whole) or by the action bar at its foot (no bar covers half a line or half a button).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { actionBar, checkPage, demoFilesReady, slot } from "./helpers/coreLoop";
import { caseFiles } from "./helpers/idb";

test.skip(!process.env.FINAL, "set FINAL=1");
test.describe.configure({ mode: "serial" });
// device scale 2: the frames are pitch material and README pictures, crisp on a retina screen and in a video
test.use({ baseURL: process.env.FINAL_BASE ?? "https://hourseal.vercel.app", timezoneId: "Asia/Kolkata", actionTimeout: 30_000, deviceScaleFactor: 2 });

const OUT = process.env.FINAL_OUT ?? resolve(__dirname, "../../pitch/screenshots/final");
const RAW = resolve(OUT, "flow-raw.json");
// one country per invocation keeps the other's text
const raw: Record<string, string> = existsSync(RAW) ? JSON.parse(readFileSync(RAW, "utf8")) : {};
const save = () => writeFileSync(RAW, JSON.stringify(raw, null, 2));
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

type Opts = { at?: (p: Page) => Promise<void>; full?: boolean; widths?: number[] };
/** Every finite animation on the page has finished (a pen ring, a seal, a fade); spinners and shimmers run on. */
const settled = (page: Page) =>
  page
    .waitForFunction(
      () =>
        document.getAnimations().every((a) => {
          const t = a.effect?.getComputedTiming();
          return a.playState !== "running" || t?.iterations === Infinity || t?.endTime === Infinity;
        }),
      undefined,
      { timeout: 8000, polling: 100 },
    )
    .catch(() => {});
/** The page's visible <main> (earlier screens stay in the DOM, hidden). */
const MAIN = "main:visible";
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
const SNAP_PROBE = () => {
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
  return { y0, edge0, foot0, max, lines, controls, rules, stickies };
};
type Probe = NonNullable<ReturnType<typeof SNAP_PROBE>>;
/** What the edge cuts at scroll offset `d` from the probe's (empty: nothing). */
function cutsAt(p: Probe, d: number): string[] {
  const e = p.edge0 + d;
  const out: string[] = [];
  for (const l of p.lines) if (l.top < e - 0.5 && l.bottom > e + 0.5) out.push(`text "${l.what}" cut`);
  // a control just above the edge counts too: its underline (a tab's) can show below it
  for (const c of p.controls) if (c.top < e + 8 && c.bottom > e - 4) out.push(`${c.what} under the edge`);
  // the foot: no text line or control cut by the action bar (or the viewport's foot)
  const f = p.foot0 + d;
  for (const l of p.lines) if (l.top < f - 0.5 && l.bottom > f + 0.5) out.push(`text "${l.what}" cut at the foot`);
  for (const c of p.controls) if (c.top < f - 0.5 && c.bottom > f + 0.5) out.push(`${c.what} cut at the foot`);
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
 * after which nothing is cut (cutsAt). A frame at the page's top only moves down.
 */
const snap = async (page: Page) => {
  const p = await page.evaluate(SNAP_PROBE);
  if (!p) return;
  for (let k = 0; k <= 320; k++) {
    for (const d of k ? [-k, k] : [0]) {
      if (p.y0 + d < 0 || p.y0 + d > p.max) continue;
      if (!cutsAt(p, d).length) {
        if (d) await page.evaluate((d) => window.scrollBy({ top: d, behavior: "instant" }), d);
        return;
      }
    }
  }
};
/** The frame as shot: anything the chrome's edge or the foot cuts (fails the spec, softly, so every frame is still shot). */
async function edgeCuts(page: Page): Promise<string[]> {
  const p = await page.evaluate(SNAP_PROBE);
  return p ? cutsAt(p, 0) : [];
}
/**
 * Green drawn outside a depicted third-party artefact (no green in HourSeal's own UI): the visible elements whose text,
 * background or border colour is green-dominant, outside [data-artefact].
 */
async function ownGreen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const green = (c: string) => {
      const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c);
      if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return false;
      const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
      return g > r + 40 && g > b + 25;
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (el.closest("[data-artefact]") || !el.checkVisibility()) continue;
      const cs = getComputedStyle(el);
      if ([cs.color, cs.backgroundColor, cs.borderTopColor].some(green) || [el.getAttribute("fill"), el.getAttribute("stroke")].some((c) => c && /^#0a7a47$/i.test(c)))
        out.push(`<${el.tagName.toLowerCase()}.${el.className}> ${(el.textContent ?? "").trim().slice(0, 30)}`.slice(0, 80));
    }
    return out.slice(0, 8);
  });
}
/** Off every control: the page's right margin, half way down (a click leaves its hover tint otherwise). */
const mouseAway = async (page: Page) => {
  const v = page.viewportSize()!;
  await page.mouse.move(v.width - 2, Math.round(v.height / 2));
};
/** For a full-page frame only: every shot that fades in on entering the view is brought into it once, then back up. */
const reveal = (page: Page) =>
  page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  });
/** For a full-page frame only: bottom-pinned bars (sticky or fixed, with a bottom) drawn in their place in the flow. */
const unpin = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    if (!on) {
      document.querySelectorAll("[data-shot-unpinned]").forEach((e) => e.removeAttribute("data-shot-unpinned"));
      document.getElementById("shot-unpin")?.remove();
      return;
    }
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const cs = getComputedStyle(el);
      if ((cs.position === "sticky" || cs.position === "fixed") && cs.bottom !== "auto" && el.checkVisibility()) el.setAttribute("data-shot-unpinned", "");
    }
    const st = document.createElement("style");
    st.id = "shot-unpin";
    st.textContent = "[data-shot-unpinned]{position:static!important}";
    document.head.appendChild(st);
  }, on);
async function shot(page: Page, name: string, { at, full = false, widths = [1440, 390] }: Opts = {}) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(700);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (at) {
      await at(page);
      await page.waitForTimeout(400);
    }
    await snap(page);
    await page.waitForTimeout(150);
    await mouseAway(page);
    await page.waitForTimeout(250); // past the 150 ms colour transition
    await settled(page);
    await page.screenshot({ path: `${OUT}/${name}-${w}.png` });
    // no text line, control or rule cut by the sticky chrome in any frame (R5 review I1)
    expect.soft(await edgeCuts(page), `${name}-${w}: cut by the chrome's edge`).toEqual([]);
    // no green in HourSeal's own UI, only inside a depicted artefact
    expect.soft(await ownGreen(page), `${name}-${w}: green outside [data-artefact]`).toEqual([]);
    // a sample case says so on screen (R1): the top bar's "Sample case" tag at 1440
    if (w > 500 && /\/case\//.test(page.url())) await expect.soft(page.getByText("Sample case", { exact: true }).filter({ visible: true }).first(), `${name}: "Sample case" on screen`).toBeVisible();
    if (w > 500) raw[name] = (await page.locator(MAIN).first().innerText().catch(() => "")).slice(0, 8000);
    if (full) {
      await reveal(page);
      await settled(page);
      await unpin(page, true);
      await page.waitForTimeout(200);
      await settled(page);
      await page.screenshot({ path: `${OUT}/${name}-${w}-full.png`, fullPage: true });
      await unpin(page, false);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  save();
}
/** In the page: the bottom of the sticky chrome (the top bar, and the phone's step line under it). */
const CHROME = () => Math.max(0, ...[...document.querySelectorAll("header, .mstep")].filter((e) => e.checkVisibility() && getComputedStyle(e).position === "sticky").map((e) => e.getBoundingClientRect().bottom));
/** The first visible `sel`'s top 16 px (plus `lift`) under the sticky chrome. */
const under =
  (sel: string, lift = 0) =>
  async (page: Page) => {
    const chrome = await page.evaluate(CHROME);
    await page
      .locator(sel)
      .filter({ visible: true })
      .first()
      .evaluate((el, [chrome, lift]) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - chrome - 16 - lift, behavior: "instant" }), [chrome, lift] as const);
  };
/** The element's (or its `closest` ancestor's) top 16 px (plus `lift`) under the sticky chrome. */
const underLoc = (pick: () => ReturnType<Page["locator"]>, closest?: string, lift = 0) => async (page: Page) => {
  const chrome = await page.evaluate(CHROME);
  await pick()
    .filter({ visible: true })
    .first()
    .evaluate(
      (el, { closest, lift, chrome }) => {
        const target = (closest && el.closest(closest)) || el;
        window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - chrome - 16 - lift, behavior: "instant" });
      },
      { closest, lift, chrome },
    );
};
const near = (text: string, lift = 0) => async (page: Page) => {
  await page.getByText(text, { exact: false }).filter({ visible: true }).first().scrollIntoViewIfNeeded();
  if (lift) await page.evaluate((y) => window.scrollBy({ top: -y, behavior: "instant" }), lift);
};

/** The visible Check page's section (one question per page). */
const beat = (page: Page, name?: string) => page.locator(name ? `${MAIN} section[data-beat="${name}"]` : `${MAIN} section[data-beat]`).filter({ visible: true });

/** On the phone's first screen (no scroll): the open difference's answers, and whether each is in view (R2). */
async function mismatchAnswersAt390(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const m = await page.evaluate(() => {
    const vh = window.innerHeight;
    const box = [...document.querySelectorAll("[data-mismatch]")].find((e) => e.checkVisibility());
    const uses = box ? [...box.querySelectorAll<HTMLElement>(".choice")].filter((b) => b.checkVisibility()) : [];
    return uses.map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), inView: r.top >= 0 && r.bottom <= vh };
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  return m;
}

async function startDemo(page: Page, tile: "India" | "Indonesia") {
  await page.goto("/demo");
  const button = page.getByRole("button", { name: new RegExp(`in ${tile},`) });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  raw[`${tile}-tile`] = await button.innerText();
  await button.click();
  // one retry through the chooser's own "Try again" if starting the case failed (recorded, so it is not hidden)
  const failed = page.getByRole("alert").getByRole("button", { name: "Try again" }).first();
  const opened = page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 60_000 });
  opened.catch(() => {}); // awaited below when it wins; a lost race must not be an unhandled rejection
  const first = await Promise.race([opened.then(() => "opened" as const), failed.waitFor({ timeout: 60_000 }).then(() => "failed" as const)]);
  if (first === "failed") {
    test.info().annotations.push({ type: "demo-start-retry", description: `${tile}: the sample case did not start; pressed Try again` });
    console.warn(`[startDemo] ${tile}: the sample case did not start; pressed Try again`);
    await failed.click();
    await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 60_000 });
  } else await opened;
  return page.url().match(/[0-9a-f]{8}-[0-9a-f-]{27}/)![0];
}

async function walk(page: Page, tile: "India" | "Indonesia", t: "in" | "id") {
  const nFiles = t === "in" ? 2 : 3;
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, `${t}-00-landing`, { full: true });
  await page.goto("/demo");
  await page.waitForTimeout(800);
  await shot(page, `${t}-01-demo-chooser`);
  const id = await startDemo(page, tile);
  await demoFilesReady(page, nFiles, { retry: true });
  raw[`${t}-day-first-asked`] = String(await page.getByRole("button", { name: /^Day first/ }).count());
  await page.waitForTimeout(500);
  await shot(page, `${t}-02-evidence-files`, { full: true });

  const panel = page.getByRole("region", { name: "What the AI sees" }).filter({ visible: true });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 25_000 });
  await shot(page, `${t}-03-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  // the sample case's picker starts on its victim (initialVictim): recorded as found, never clicked
  const picker = page.locator("[data-victim-picker]").filter({ visible: true }).first();
  raw[`${t}-picker-state`] = (await picker.getAttribute("data-victim-picker").catch(() => null)) ?? "";
  raw[`${t}-picker`] = await picker.innerText().catch(() => "");
  raw[`${t}-picker-checked`] = String(
    await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('[data-victim-picker] input[type="radio"]')].find((r) => r.checked && r.checkVisibility())?.closest("label")?.innerText ?? "none"),
  );
  if (raw[`${t}-picker-state`]) await shot(page, `${t}-04-picker`, { at: under("[data-victim-picker]") });
  // the step's end: what the AI gets from the receipt, above the action bar's "Extract the details"
  await shot(page, `${t}-05-extract`, { at: underLoc(() => page.locator('[aria-labelledby="ai-sees-title"] .receipt'), undefined, 40) });

  // home
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]').filter({ visible: true })).toBeVisible();
  await shot(page, `${t}-06-home`, { full: true });

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, nFiles, { retry: true });
  // the extraction request waits until the "extracting" frame is shot (a fast answer would end the screen first);
  // then it goes on as sent, nothing in it changed
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/extract", async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  await actionBar(page).getByRole("button", { name: "Extract the details" }).click();
  const progress = page.getByRole("list", { name: "Extraction progress" }).filter({ visible: true });
  await expect(progress).toBeVisible();
  // the list itself, with its "takes" line above it
  await shot(page, `${t}-07-extracting`, { widths: [1440], at: underLoc(() => progress, undefined, 64) });
  release();
  await page.waitForURL(new RegExp(`/case/${id}/review(\\?.*)?$`), { timeout: 150_000 });
  await expect(beat(page)).toHaveCount(1, { timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  raw[`${t}-provider`] = String(x?.result.provider);
  raw[`${t}-extraction`] = `provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`;
  raw[`${t}-busy-notice`] = String(await page.getByText(/The AI is busy/).filter({ visible: true }).count());
  console.log(`${t} provider ${x?.result.provider} ${x?.ms} ms busy=${raw[`${t}-busy-notice`]}`);
  save();
  await page.waitForTimeout(800);

  // Check, one question per page (India: the receipt-vs-chat difference first; Indonesia: the numbers)
  raw[`${t}-first-beat`] = (await checkPage(page)) ?? "";
  if (raw[`${t}-first-beat`] === "mismatch") raw[`${t}-mismatch-answers-390`] = JSON.stringify(await mismatchAnswersAt390(page));
  let m = 0;
  for (let i = 0; i < 5 && (await checkPage(page)) === "mismatch"; i++) {
    m++;
    const q = beat(page, "mismatch").locator("[data-mismatch]");
    await shot(page, `${t}-08-check-mismatch-${m}`, { full: m === 1 });
    await q.getByRole("radio", { name: /, as on the receipt$/ }).check();
    await page.waitForTimeout(600);
    if (m === 1) await shot(page, `${t}-08b-check-mismatch-answered`);
    const before = await beat(page).locator("h1").first().textContent();
    await actionBar(page).getByRole("button", { name: "Continue" }).click();
    await expect.poll(() => beat(page).locator("h1").first().textContent()).not.toBe(before);
  }
  raw[`${t}-mismatches`] = String(m);
  await expect(beat(page, "numbers")).toHaveCount(1);
  await shot(page, `${t}-09-check-numbers`, { full: true });
  // the numbers page: answer "How much did you send here?" with the first choice (the receipt's), then confirm
  const asks = beat(page, "numbers").getByRole("group", { name: "How much did you send here?" });
  const nAsks = await asks.count();
  raw[`${t}-amount-asks`] = String(nAsks);
  if (nAsks) {
    raw[`${t}-amount-ask-text`] = await asks.first().innerText();
    raw[`${t}-amount-choice-from`] = JSON.stringify(await asks.first().locator("[data-choice-from]").allInnerTexts());
    const toAsk = underLoc(() => asks, undefined, 48);
    await shot(page, `${t}-09b-check-amount-question`, { at: toAsk });
    for (let k = 0; k < nAsks; k++) {
      const ask = asks.nth(k);
      if (await ask.locator('button[aria-pressed="true"]').count()) continue;
      const choice = ask.getByRole("button").filter({ visible: true }).first();
      await choice.click();
      await expect(choice).toHaveAttribute("aria-pressed", "true");
    }
    await shot(page, `${t}-09c-check-amount-answered`, { at: toAsk });
  }
  await actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(beat(page, "suspects")).toHaveCount(1);
  await page.waitForTimeout(600);

  // who did you pay?
  await shot(page, `${t}-10-check-who-paid`, { full: true });
  await answerWhoPaid(page, t);
  await shot(page, `${t}-11-check-ready`, { full: true });

  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: /^(Your report|Report to IASC)$/ }).filter({ visible: true })).toBeVisible();
  await shot(page, `${t}-12-report-top`, { full: true });
  const story = page.getByRole("region", { name: "Read this before it goes in your report" }).filter({ visible: true });
  if (await story.count()) {
    await shot(page, `${t}-12b-story-card`, { at: underLoc(() => story) });
    raw[`${t}-story-card`] = await story.innerText();
    await readStoryFinal(page, t);
  }
  await expect(page.locator("#story.story-read").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  raw[`${t}-story-after`] = await page.locator("#story").filter({ visible: true }).innerText();
  await shot(page, `${t}-13-report`, { full: true });
  if (t === "in") {
    const line = page.getByText("I paid to", { exact: false }).filter({ visible: true }).first();
    raw["in-1930-paid-to"] = await line.innerText().catch(() => "");
    expect.soft(raw["in-1930-paid-to"], "1930 line: the receipt's payee").toMatch(/secure\.helpdesk\.mh@okaxis/);
    raw["in-1930-card"] = await page.locator("#call").filter({ visible: true }).innerText().catch(() => "");
    await shot(page, `${t}-13b-report-1930`, { at: underLoc(() => page.locator("#call-card-title"), "section", 24) });
    await shot(page, `${t}-14-report-portal`, { at: underLoc(() => page.locator("#portal")) });
    await shot(page, `${t}-15-bank-letter`, { at: near("The Branch Manager", 120) });
  } else {
    // the IASC forms as a section of the report (its rule and the end of the section above it), never framed as if
    // its heading started the page (taste-8, in-14)
    await shot(page, `${t}-14-iasc-forms`, { at: underLoc(() => page.locator(".iasc-forms"), undefined, 64) });
    await shot(page, `${t}-14b-data-korban`, { at: underLoc(() => page.locator(".formsteps h3", { hasText: "Data Korban" }), "li") });
    raw["id-masked-hint"] = String(await page.getByText("Type your full account number", { exact: false }).filter({ visible: true }).count());
    await shot(page, `${t}-15-iasc-chronology`, { at: near("Kronologi Kejadian (Chronology, with times)", 48) });
    const holder = page.getByText("Nama pemilik rekening tujuan", { exact: false }).filter({ visible: true }).first();
    raw["id-holder-line"] = await holder.innerText().catch(() => "");
    expect.soft(raw["id-holder-line"], "no chat display name as an account holder").not.toContain("CS Bank Nusantara");
    await shot(page, `${t}-16-police-letter`, { at: near("Nama pemilik rekening tujuan", 200) });
  }
  expect.soft(await page.getByText("We didn't find this", { exact: false }).filter({ visible: true }).count(), `${t}: "We didn't find this" on the report`).toBe(0);
  save();

  // seal (one per country)
  const files = await caseFiles(page, id);
  raw[`${t}-files`] = files.map((f) => `${f.name} (${f.buffer.length} B)`).join(", ");
  await page.getByRole("button", { name: "Seal my evidence pack" }).filter({ visible: true }).first().click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("list", { name: "Sealing progress" }).filter({ visible: true })).toBeVisible();
  await shot(page, `${t}-17-sealing`, { widths: [1440] });
  await expect(page.getByTestId("pack-tsa-time").filter({ visible: true })).toBeVisible({ timeout: 90_000 });
  const link = page.getByTestId("pack-verify-link").filter({ visible: true });
  await expect(link).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, `${t}-18-sealed`, { full: true });
  // on a phone the link's row, with its label above it (at 1440 it is in the seal panel beside the page, in frame 18)
  await shot(page, `${t}-19-pack-verify-link`, { widths: [390], at: underLoc(() => page.getByText("Verify link, for your bank or the police", { exact: true }).or(link)) });
  raw[`${t}-tsa`] = await page.getByTestId("pack-tsa-time").filter({ visible: true }).innerText();
  // the visible link is the whole URL (U4 item 10), with Copy beside it
  raw[`${t}-verify-link-text`] = await link.innerText();
  raw[`${t}-verify-link`] = (await link.getAttribute("title")) ?? raw[`${t}-verify-link-text`];
  expect.soft(raw[`${t}-verify-link-text`].trim(), "the whole verify URL on screen").toMatch(/^https:\/\/hourseal\.vercel\.app\/verify\/[A-Za-z0-9_-]{22}$/);
  await expect.soft(page.getByRole("button", { name: "Copy the link" }).filter({ visible: true })).toBeVisible();
  raw[`${t}-seal-url`] = page.url();
  save();
  const verifySlug = raw[`${t}-verify-link`].match(/verify\/([A-Za-z0-9_-]+)/)![1];
  return { id, verifySlug, files };
}

/** The judge's story when the AI could not write it: India's matches the sample chat (never the CBI test text). */
const STORY_FINAL = {
  in: "A man who said he was Inspector Rathore of the Mumbai Cyber Cell told me a parcel in my name had drugs and passports, and that I was under digital arrest. He said I must move my savings to an RBI safe custody account to prove I was innocent, so I paid ₹49,999 by UPI. Then he asked for ₹2,40,000 more.",
  id: "Saya dihubungi orang yang mengaku CS Bank Nusantara. Ia meminta kode OTP lalu menyuruh saya mentransfer biaya verifikasi dan biaya aktivasi ke dua rekening, total Rp 4.000.000.",
};
async function readStoryFinal(page: Page, t: "in" | "id") {
  const card = page.getByRole("region", { name: "Read this before it goes in your report" }).filter({ visible: true });
  if (!(await card.getByText("Needs you").count())) return;
  const write = card.getByRole("button", { name: "Save my story" });
  raw[`${t}-story-typed`] = "";
  if (await write.count()) {
    await card.getByLabel("What happened").fill(STORY_FINAL[t]);
    raw[`${t}-story-typed`] = STORY_FINAL[t];
    await write.click();
  }
  const read = card.getByRole("button", { name: /^I've read (?:it|the chronology)$/ });
  if (await read.count()) await read.click();
  await expect(card.getByText("Needs you")).toHaveCount(0);
}

/** "Who did you pay?": the AI's names (none is the scammer's), a possible case number (not the scammer's), the rest (the scammer's). */
async function answerWhoPaid(page: Page, t: string) {
  const primary = actionBar(page).getByRole("button", { name: "Make my report" });
  for (let i = 0; i < 30 && !(await primary.isEnabled()); i++) {
    const open = beat(page, "suspects");
    if ((await open.count()) !== 1) break;
    const names = open.locator("[data-ai-names]").getByRole("button", { name: /^(None of these is|The others aren't) the scammer's$/ });
    const ask = open.locator('[data-suspect][data-choice="none"]');
    if (await names.count()) {
      await shot(page, `${t}-10b-ai-names`, { widths: [1440], at: underLoc(() => open.locator("[data-ai-names]")) });
      raw[`${t}-ai-names`] = await open.locator("[data-ai-names]").innerText();
      await names.click();
      await expect(open.locator('[data-ai-names] [data-choice="none"]')).toHaveCount(0);
    } else if (await ask.count()) {
      const row = ask.first();
      const key = await row.getAttribute("data-suspect");
      const caseLike = (await row.getByText("This may be a case number").count()) > 0;
      raw[`${t}-suspect-${key}`] = (caseLike ? "case-number row: " : "row: ") + (await row.innerText());
      await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
      await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`).filter({ visible: true })).toHaveCount(0);
    } else break;
    await page.waitForTimeout(400);
  }
  await expect(primary).toBeEnabled({ timeout: 20_000 });
}

/** The verify page: before any drop, the sealed files (holds, petrol), and for India one file changed by a bit (broken, red). */
async function verify(page: Page, t: "in" | "id", slug: string, files: Awaited<ReturnType<typeof caseFiles>>) {
  await page.goto(`/verify/${slug}`);
  await expect(page.getByTestId("pack-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 30_000 });
  await shot(page, `${t}-20-verify-start`, { full: true });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-holds`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-21-verify-holds`, { full: true });
  if (t !== "in") return;
  await page.goto(`/verify/${slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const edited = files.map((f) => {
    if (!f.name.endsWith(".png")) return f;
    const buffer = Buffer.from(f.buffer);
    buffer[buffer.length - 1] ^= 1;
    return { ...f, buffer };
  });
  await page.getByLabel("Choose files to check").setInputFiles(edited);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different", { timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-broken`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-22-verify-broken`, { full: true });
}

test("final frames: India", async ({ page }) => {
  test.setTimeout(900_000);
  const r = await walk(page, "India", "in");
  await verify(page, "in", r.verifySlug, r.files);
});

test("final frames: Indonesia", async ({ page }) => {
  test.setTimeout(900_000);
  const r = await walk(page, "Indonesia", "id");
  await verify(page, "id", r.verifySlug, r.files);
});
