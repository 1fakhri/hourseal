// Final pitch frames from PRODUCTION (https://hourseal.vercel.app), one full run per demo country, at 1440x900 and
// 390x844 (viewport frames, plus "-full" full-page frames where a screen scrolls). Also writes flow-raw.json, the
// on-screen text of each frame, for the flow log. Only runs with FINAL=1, one worker, with a config that has no
// webServer (production is captured, never a local server):
// `FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts --workers=1` (`-g India|Indonesia`
// runs one country). Mind the Gemini free tier (about 20 requests a day per model: one extraction per country per run)
// and the seal limiter (10 per session, 30 an hour per IP: one seal per country per run).
// What the app shows is recorded, not enforced: checks on the app's content are soft (expect.soft), so one finding
// never costs the rest of a run (and its Gemini extraction). Only the walk's own navigation is hard.
// Screens as of U4/U5: the phone mismatch answers sit under the sentence; amount choices say where they come from
// ([data-choice-from]); who-paid buttons stay neutral until tapped; the demo picker is already answered and is framed
// under the header ([data-victim-picker]); "Paid to" is the receipt's payee; Indonesian forms are in Bahasa Indonesia;
// a masked own account asks for the full number; the sealed screen shows the whole verify URL with Copy.
// U6: on the phone each Check beat's answer is a sticky bar (the answer exists twice in the DOM, one copy hidden per
// width: visible locators); the who-paid group answer shows only while the "Found in your chat" list is on screen;
// Indonesia offers one amount choice plus "Enter the amount"; the phone report's sticky bar holds the urgent action
// (Call 1930 / Open the IASC website) and Seal waits in the page as a secondary button.
// Framing (recapture 2): the mouse is moved off the page before every shot (no hover tint); a full-page frame draws
// bottom-pinned (sticky/fixed) bars in their place in the flow, not mid-page (the viewport frame shows them pinned);
// India's story, when the judge must write it, matches the demo chat (Inspector Rathore, Mumbai Cyber Cell).
// Framing (R4 fix round 1, taste-8 ruling 13): every frame waits for every finite animation to finish (nothing
// half-drawn: a pen ring, a seal ring), and a scrolled frame snaps so nothing is cut under the sticky header: a rule
// just under it moves under the header's own rule, a line of text cut by it shows whole. FINAL_AUDIT=<dir> with
// audit-fn.txt and fontchk-fn.txt in it also runs the collision audit and the font check on every viewport frame and
// writes final-audit.json beside the frames.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { demoFilesReady, pickMismatchSide, slot } from "./helpers/coreLoop";

test.skip(!process.env.FINAL, "set FINAL=1");
test.describe.configure({ mode: "serial" });
test.use({ baseURL: process.env.FINAL_BASE ?? "https://hourseal.vercel.app", timezoneId: "Asia/Kolkata", actionTimeout: 30_000 });

const OUT = process.env.FINAL_OUT ?? resolve(__dirname, "../../pitch/screenshots/final");
const RAW = resolve(OUT, "flow-raw.json");
// one country per invocation keeps the other's text
const raw: Record<string, string> = existsSync(RAW) ? JSON.parse(readFileSync(RAW, "utf8")) : {};
const save = () => writeFileSync(RAW, JSON.stringify(raw, null, 2));
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

type Opts = { at?: (p: Page) => Promise<void>; full?: boolean; widths?: number[] };
/** Every finite animation on the page has finished (a pen ring, a seal ring, a fade); spinners and shimmers run on. */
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
/**
 * What the sticky header's bottom edge would cut if the page were scrolled `d` px further (R5 review I1), on line
 * boxes, never glyph boxes (Mukta's glyph box is taller than its line, so glyph boxes of adjacent lines overlap):
 * - a text line whose line box straddles the edge;
 * - a control (button, tab, field) that straddles it or starts within 8 px under it;
 * - a true rule (a top border with no side borders, or an hr) on the edge or within 24 px under it (it reads as a
 *   second header rule; one hidden behind the header's own rule is fine, R6 review m1);
 * - a sticky block (the rail) the edge cuts: sticky content is pinned only while it is stuck. Past the end of its
 *   sticky range it moves with the page, so its position is modelled for each offset, and it must be whole or gone
 *   (R6 review I1). Content inside fixed things and stuck blocks never moves with the scroll and is left out.
 * Text a scroll pane clips is measured as the pane shows it.
 */
const SNAP_PROBE = () => {
  const header = document.querySelector("header");
  const main = document.querySelector("main");
  if (!header || !main || getComputedStyle(header).position !== "sticky") return null;
  const y0 = window.scrollY;
  type Box = { top: number; bottom: number; what: string };
  // a top-sticky block: its natural place, the end of its range (its parent's content box) and where it sticks
  type Sticky = { nat: number; end: number; h: number; stick: number; what: string };
  const stickies: Sticky[] = [];
  const pinned = new WeakMap<Element, boolean>();
  const isPinned = (el: Element | null): boolean => {
    if (!el || el === main) return false;
    if (pinned.has(el)) return pinned.get(el)!;
    const cs = getComputedStyle(el);
    const pos = cs.position;
    let v = pos === "fixed" || pos === "sticky" || isPinned(el.parentElement);
    if (pos === "sticky" && cs.top !== "auto" && el.checkVisibility() && el.parentElement) {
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
  for (const el of main.querySelectorAll<HTMLElement>('button, a.btn, [role="tab"], input:not([type="hidden"]), select, textarea')) {
    if (!el.checkVisibility() || isPinned(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0) controls.push({ top: r.top + y0, bottom: r.bottom + y0, what: `control "${(el.textContent ?? "").trim().slice(0, 30)}"` });
  }
  for (const el of main.querySelectorAll<HTMLElement>("*")) {
    const cs = getComputedStyle(el);
    const rule =
      el.tagName === "HR" ||
      (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none" && !(parseFloat(cs.borderLeftWidth) > 0) && !(parseFloat(cs.borderRightWidth) > 0));
    if (!rule || !el.checkVisibility() || isPinned(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 120) rules.push({ top: r.top + y0, bottom: r.top + y0 + 1, what: `rule <${el.tagName.toLowerCase()}.${el.className}>`.slice(0, 60) });
  }
  for (const el of main.querySelectorAll<HTMLElement>("*")) isPinned(el); // every sticky block, even an empty-text one
  const edge0 = header.getBoundingClientRect().bottom + y0;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return { y0, edge0, max, lines, controls, rules, stickies };
};
type Probe = NonNullable<ReturnType<typeof SNAP_PROBE>>;
/** What the edge cuts at scroll offset `d` from the probe's (empty: nothing). */
function cutsAt(p: Probe, d: number): string[] {
  const e = p.edge0 + d;
  const out: string[] = [];
  for (const l of p.lines) if (l.top < e - 0.5 && l.bottom > e + 0.5) out.push(`text "${l.what}" cut`);
  for (const c of p.controls) if (c.top < e + 8 && c.bottom > e + 0.5) out.push(`${c.what} under the edge`);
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
 * A scrolled frame shows nothing cut under the sticky header: the smallest scroll nudge (up to 320 px either way, up
 * first on a tie; a rail at the end of its range needs about 250) after which nothing is cut by the header's edge (cutsAt).
 */
const snap = async (page: Page) => {
  const p = await page.evaluate(SNAP_PROBE);
  if (!p || p.y0 === 0) return;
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
/** The frame as shot: anything the header's edge cuts (fails the spec, softly, so every frame is still shot). */
async function edgeCuts(page: Page): Promise<string[]> {
  const p = await page.evaluate(SNAP_PROBE);
  return p && p.y0 > 0 ? cutsAt(p, 0) : [];
}
/** FINAL_AUDIT=<dir>: the collision audit and the font check (scratch functions) on each viewport frame. */
const AUDIT_DIR = process.env.FINAL_AUDIT;
const auditFns = AUDIT_DIR ? { audit: readFileSync(resolve(AUDIT_DIR, "audit-fn.txt"), "utf8"), fonts: readFileSync(resolve(AUDIT_DIR, "fontchk-fn.txt"), "utf8") } : null;
const audits: Record<string, unknown> = {};
async function auditFrame(page: Page, frame: string) {
  if (!auditFns) return;
  const audit = await page.evaluate(`(${auditFns.audit})()`).catch((e) => [`audit error: ${e}`]);
  const fonts = await page.evaluate(`(${auditFns.fonts})()`).catch((e) => ({ error: String(e) }));
  audits[frame] = { audit, fonts };
  writeFileSync(resolve(OUT, "final-audit.json"), JSON.stringify(audits, null, 2));
}
/** Off every control: the page's right margin, half way down (a click leaves its hover tint otherwise). */
const mouseAway = async (page: Page) => {
  const v = page.viewportSize()!;
  await page.mouse.move(v.width - 2, Math.round(v.height / 2));
};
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
      await snap(page);
      await page.waitForTimeout(150);
    }
    await mouseAway(page);
    await page.waitForTimeout(250); // past the 150 ms colour transition
    await settled(page);
    await page.screenshot({ path: `${OUT}/${name}-${w}.png` });
    await auditFrame(page, `${name}-${w}`);
    // no text line, control or rule cut by the sticky header in any frame (R5 review I1)
    expect.soft(await edgeCuts(page), `${name}-${w}: cut by the header's edge`).toEqual([]);
    if (w > 500) raw[name] = (await page.locator("main").first().innerText().catch(() => "")).slice(0, 8000);
    if (full) {
      // the Sealed page's seal draws in when it is first on screen: bring it into view and let it draw before the
      // full-page capture, or the capture shows its reserved corner empty (R3 review, I3)
      // (from 1080 px the seal is the rail's hero, taste-7 ruling 2; the stack's corner seal is hidden there)
      const seal = page.locator(".sealed-seal:visible, .rail-seal-hero:visible");
      if (await seal.count()) {
        await seal.first().scrollIntoViewIfNeeded();
        await page.waitForTimeout(2500);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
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
/** `sel`'s top 16 px under the sticky header (as the app lands the picker, U4 item 9). */
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header - 16, behavior: "instant" });
  }, sel);
};
/** The element's top 16 px under the sticky header (the header holds the demo ribbon). */
const underLoc = (pick: () => ReturnType<Page["locator"]>, closest?: string, lift = 0) => async () => {
  await pick()
    .first()
    .evaluate(
      (el, { closest, lift }) => {
        const target = (closest && el.closest(closest)) || el;
        const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
        window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - header - 16 - lift, behavior: "instant" });
      },
      { closest, lift },
    );
};
const near = (text: string, lift = 0) => async (page: Page) => {
  await page.getByText(text, { exact: false }).first().scrollIntoViewIfNeeded();
  if (lift) await page.evaluate((y) => window.scrollBy({ top: -y, behavior: "instant" }), lift);
};

/** On the phone's first screen (no scroll): the open mismatch's visible answers (R2: the radio sentences). */
async function mismatchAnswersAt390(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const m = await page.evaluate(() => {
    const vh = window.innerHeight;
    const box = document.querySelector("[data-mismatch]");
    const uses = box ? [...box.querySelectorAll<HTMLElement>(".choice")].filter((b) => b.checkVisibility()) : [];
    return uses.map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), inView: r.top >= 0 && r.bottom <= vh };
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  return m;
}

/** Every file of this case as stored on the device (the demo's files are made in the browser), for setInputFiles. */
async function caseFiles(page: Page, id: string) {
  const all = await page.evaluate(
    (caseId) =>
      new Promise<Array<{ name: string; b64: string }>>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction("files").objectStore("files").index("caseId").getAll(caseId);
          get.onsuccess = async () => {
            const out: Array<{ name: string; b64: string }> = [];
            for (const f of get.result as Array<{ name: string; blob: Blob }>) {
              const bytes = new Uint8Array(await f.blob.arrayBuffer());
              let bin = "";
              for (const x of bytes) bin += String.fromCharCode(x);
              out.push({ name: f.name, b64: btoa(bin) });
            }
            res(out);
          };
          get.onerror = () => rej(get.error);
        };
      }),
    id,
  );
  return all.map((f) => ({
    name: f.name,
    mimeType: f.name.endsWith(".zip") ? "application/zip" : f.name.endsWith(".txt") ? "text/plain" : "image/png",
    buffer: Buffer.from(f.b64, "base64"),
  }));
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
    test.info().annotations.push({ type: "demo-start-retry", description: `${tile}: the demo case did not start; pressed Try again` });
    console.warn(`[startDemo] ${tile}: the demo case did not start; pressed Try again`);
    await failed.click();
    await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 60_000 });
  } else await opened;
  return page.url().match(/[0-9a-f]{8}-[0-9a-f-]{27}/)![0];
}

async function walk(page: Page, tile: "India" | "Indonesia", t: "in" | "id") {
  const nFiles = t === "in" ? 2 : 3;
  await page.goto("/");
  await shot(page, `${t}-00-landing`, { full: true });
  await page.goto("/demo");
  await page.waitForTimeout(800);
  await shot(page, `${t}-01-demo-chooser`);
  const id = await startDemo(page, tile);
  await demoFilesReady(page, nFiles, { retry: true });
  raw[`${t}-day-first-asked`] = String(await page.getByRole("button", { name: /^Day first/ }).count());
  await page.waitForTimeout(500);
  await shot(page, `${t}-02-evidence-files`, { full: true });

  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 25_000 });
  await shot(page, `${t}-03-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  // the demo's picker starts on the demo's victim (initialVictim): recorded as found, never clicked
  const picker = page.locator("[data-victim-picker]").first();
  raw[`${t}-picker-state`] = (await picker.getAttribute("data-victim-picker")) ?? "";
  raw[`${t}-picker`] = await picker.innerText().catch(() => "");
  raw[`${t}-picker-checked`] = String(
    await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('[data-victim-picker] input[type="radio"]')].find((r) => r.checked)?.closest("label")?.innerText ?? "none"),
  );
  // the picker ends the evidence step's task column, where the rail's sticky range ends too: framed from its foot, so
  // the rail beside it is whole (R6 review I1), and on a phone clear of the sticky Extract bar
  await shot(page, `${t}-04-picker`, {
    at: async (p) =>
      p.evaluate(() => {
        const el = document.querySelector("[data-victim-picker]");
        if (!el) return;
        const foot = innerWidth < 1080 ? 120 : 48;
        window.scrollTo({ top: el.getBoundingClientRect().bottom + scrollY - innerHeight + foot, behavior: "instant" });
      }),
  });
  // the phone's Extract is the sticky bar: framed at the page's end, with the files and the picker above it
  await shot(page, `${t}-05-extract-button`, { widths: [1440], at: under("#extract-title") });
  await shot(page, `${t}-05-extract-button`, {
    widths: [390],
    at: async (p) => p.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })),
  });

  // home
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]')).toBeVisible();
  await shot(page, `${t}-06-home`, { full: true });

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, nFiles, { retry: true });
  await page.getByRole("button", { name: "Extract the details" }).filter({ visible: true }).click();
  const progress = page.getByRole("list", { name: "Extraction progress" });
  await expect(progress).toBeVisible();
  // the list itself, with its "takes" line above it (Gemini can take up to ~32 s; the shot is taken at once)
  await shot(page, `${t}-07-extracting`, { widths: [1440], at: underLoc(() => progress, undefined, 64) });
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 150_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible({ timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  raw[`${t}-provider`] = String(x?.result.provider);
  raw[`${t}-extraction`] = `provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`;
  raw[`${t}-busy-notice`] = String(await page.getByText(/The AI is busy/).count());
  console.log(`${t} provider ${x?.result.provider} ${x?.ms} ms busy=${raw[`${t}-busy-notice`]}`);
  save();
  await page.waitForTimeout(800);

  // Check: the first beat (India: the receipt-vs-chat mismatch; Indonesia: the numbers)
  raw[`${t}-first-beat`] = (await page.locator('section[data-state="open"]').getAttribute("data-beat")) ?? "";
  if (raw[`${t}-first-beat`] === "mismatch") raw[`${t}-mismatch-answers-390`] = JSON.stringify(await mismatchAnswersAt390(page));
  await shot(page, `${t}-08-check-mismatch-1`, { full: true });
  let m = 1;
  for (let i = 0; i < 5; i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.getAttribute("data-beat")) !== "mismatch") break;
    if (m > 1) await shot(page, `${t}-08-check-mismatch-${m}`);
    await pickMismatchSide(page, "receipt");
    await page.waitForTimeout(600);
    if (m === 1) await shot(page, `${t}-08b-check-mismatch-answered`, { at: under("section[data-beat]") });
    m++;
  }
  raw[`${t}-mismatches`] = String(m - 1);
  await expect(page.locator('section[data-beat="numbers"]')).toBeVisible();
  await shot(page, `${t}-09-check-numbers`, { at: under('section[data-beat="numbers"]'), full: true });
  // the numbers beat: answer "How much did you send here?" with the first choice (the receipt's), then confirm
  const open = page.locator('section[data-state="open"]');
  const asks = open.getByRole("group", { name: "How much did you send here?" });
  const nAsks = await asks.count();
  raw[`${t}-amount-asks`] = String(nAsks);
  if (nAsks) {
    raw[`${t}-amount-ask-text`] = await asks.first().innerText();
    raw[`${t}-amount-choice-from`] = JSON.stringify(await asks.first().locator("[data-choice-from]").allInnerTexts());
    const toAsk = async (p: Page) => {
      await asks.first().scrollIntoViewIfNeeded();
      await p.evaluate(() => window.scrollBy({ top: -200, behavior: "instant" }));
    };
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
  await open.getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).filter({ visible: true }).click();
  await expect(page.locator('section[data-beat="numbers"]')).toHaveAttribute("data-state", "done");
  await page.waitForTimeout(600);

  // who did you pay?
  await expect(page.locator('section[data-beat="suspects"]')).toBeVisible();
  await shot(page, `${t}-10-check-who-paid`, { at: under('section[data-beat="suspects"]'), full: true });
  // the phone's group answer is pinned only while the "Found in your chat" list is on screen: that list, framed
  const rest = page.locator('section[data-beat="suspects"]').getByText("Found in your chat", { exact: true });
  if (await rest.count()) await shot(page, `${t}-10c-who-paid-list`, { widths: [390], at: underLoc(() => rest) });
  await answerWhoPaid(page, t);
  await shot(page, `${t}-11-check-done`, { full: true, at: async (p) => p.locator("section[data-beat]").last().scrollIntoViewIfNeeded() });
  await shot(page, `${t}-12-check-ready`);

  await page.getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
  await shot(page, `${t}-12b-report-top`, { full: true });
  const story = page.getByRole("region", { name: "Read this before it goes in your report" });
  // from the card's heading
  await shot(page, `${t}-12c-story-card`, { at: underLoc(() => story) });
  raw[`${t}-story-card`] = await story.innerText();
  await readStoryFinal(page, t);
  raw[`${t}-story-card-after`] = await story.innerText();
  await shot(page, `${t}-13-report`, { full: true });
  if (t === "in") {
    const line = page.getByText("I paid to UPI ID", { exact: false }).first();
    raw["in-1930-paid-to"] = await line.innerText();
    expect.soft(raw["in-1930-paid-to"], "1930 line: the receipt's payee").toMatch(/secure\.helpdesk\.mh@okaxis/);
    raw["in-1930-card"] = await page.getByRole("region", { name: "Say this to the 1930 operator" }).innerText().catch(() => "");
    await shot(page, `${t}-13b-report-1930`, { at: underLoc(() => page.locator("#call-card-title"), "section", 24) });
    await shot(page, `${t}-14-report-portal`, { at: near("Paid to (account number / UPI ID)", 120) });
    await shot(page, `${t}-15-bank-letter`, { at: near("The Branch Manager") });
  } else {
    // the IASC forms as a section of the report (its rule and the end of the section above it), never framed as if
    // its heading started the page (taste-8, in-14)
    await shot(page, `${t}-14-iasc-forms`, { at: underLoc(() => page.locator("#iasc-forms-title"), "section", 120) });
    await shot(page, `${t}-14b-data-korban`, { at: underLoc(() => page.locator("h3.fa-step", { hasText: "Data Korban" }), "li", 0) });
    raw["id-masked-hint"] = String(await page.getByText("Type your full account number", { exact: false }).count());
    await shot(page, `${t}-14c-masked-account`, { at: near("Type your full account number", 260) });
    await shot(page, `${t}-15-iasc-chronology`, { at: near("Kronologi Kejadian (Chronology, with times)") });
    const holder = page.getByText("Nama pemilik rekening tujuan", { exact: false }).first();
    raw["id-holder-line"] = await holder.innerText().catch(() => "");
    expect.soft(raw["id-holder-line"], "no chat display name as an account holder").not.toContain("CS Bank Nusantara");
    await shot(page, `${t}-16-police-letter`, { at: near("Nama pemilik rekening tujuan", 200) });
  }
  expect.soft(await page.getByText("We didn't find this", { exact: false }).count(), `${t}: "We didn't find this" on the report`).toBe(0);
  save();

  // seal (one per country)
  const files = await caseFiles(page, id);
  raw[`${t}-files`] = files.map((f) => `${f.name} (${f.buffer.length} B)`).join(", ");
  await page.getByRole("button", { name: "Seal my evidence pack" }).filter({ visible: true }).first().click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible();
  await shot(page, `${t}-16-sealing`, { widths: [1440] });
  await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("pack-verify-link")).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, `${t}-17-sealed`, { full: true });
  // from the link's box (its "Verify link" label), clear of the header and the demo ribbon
  await shot(page, `${t}-18-pack-verify-link`, { at: underLoc(() => page.getByTestId("pack-verify-link"), ".ev-s") });
  raw[`${t}-tsa`] = await page.getByTestId("pack-tsa-time").innerText();
  // the visible link is the whole URL (U4 item 10), with Copy beside it
  raw[`${t}-verify-link-text`] = await page.getByTestId("pack-verify-link").innerText();
  raw[`${t}-verify-link`] = (await page.getByTestId("pack-verify-link").getAttribute("title")) ?? raw[`${t}-verify-link-text`];
  expect.soft(raw[`${t}-verify-link-text`].trim(), "the whole verify URL on screen").toMatch(/^https:\/\/hourseal\.vercel\.app\/verify\/[A-Za-z0-9_-]{22}$/);
  await expect.soft(page.getByRole("button", { name: "Copy the link" })).toBeVisible();
  raw[`${t}-seal-url`] = page.url();
  save();
  const verifySlug = raw[`${t}-verify-link`].match(/verify\/([A-Za-z0-9_-]+)/)![1];
  return { id, verifySlug, files };
}

/** The judge's story when the AI could not write it: India's matches the demo chat (never the CBI test text). */
const STORY_FINAL = {
  in: "A man who said he was Inspector Rathore of the Mumbai Cyber Cell told me a parcel in my name had drugs and passports, and that I was under digital arrest. He said I must move my savings to an RBI safe custody account to prove I was innocent, so I paid ₹49,999 by UPI. Then he asked for ₹2,40,000 more.",
  id: "Saya dihubungi orang yang mengaku CS Bank Nusantara. Ia meminta kode OTP lalu menyuruh saya mentransfer biaya verifikasi dan biaya aktivasi ke dua rekening, total Rp 4.000.000.",
};
async function readStoryFinal(page: Page, t: "in" | "id") {
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect(card).toBeVisible();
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

async function answerWhoPaid(page: Page, t: string) {
  const primary = page.getByRole("button", { name: "Make my report", includeHidden: true });
  for (let i = 0; i < 30 && !(await primary.isEnabled()); i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.count()) !== 1) break;
    if ((await open.getAttribute("data-beat")) !== "suspects") break;
    const names = open.locator("[data-ai-names]").getByRole("button", { name: /^(None of these is|The others aren't) the scammer's$/ });
    const ask = open.locator('[data-suspect][data-check][data-choice="none"]');
    if (await names.count()) {
      await shot(page, `${t}-10b-ai-names`, { widths: [1440], at: async () => open.locator("[data-ai-names]").scrollIntoViewIfNeeded() });
      raw[`${t}-ai-names`] = await open.locator("[data-ai-names]").innerText();
      await names.click();
      await expect(open.locator('[data-ai-names] [data-choice="none"]')).toHaveCount(0);
    } else if (await ask.count()) {
      const row = ask.first();
      const key = await row.getAttribute("data-suspect");
      const caseLike = (await row.getByText("This may be a case number").count()) > 0;
      raw[`${t}-suspect-${key}`] = (caseLike ? "case-number row: " : "row: ") + (await row.innerText());
      await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
      await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
    } else {
      raw[`${t}-suspects-group`] = await open.innerText();
      await open.getByRole("button", { name: "Yes, these are the scammer's" }).filter({ visible: true }).first().click();
      await expect(page.locator('[data-suspect][data-choice="none"]')).toHaveCount(0);
    }
    await page.waitForTimeout(400);
  }
  await expect(primary).toBeEnabled({ timeout: 20_000 });
}

/** The verify page: before any drop, the sealed files (green), and for India one file changed by a byte (red). */
async function verify(page: Page, t: "in" | "id", slug: string, files: Awaited<ReturnType<typeof caseFiles>>) {
  await page.goto(`/verify/${slug}`);
  await expect(page.getByTestId("pack-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 30_000 });
  await shot(page, `${t}-19-verify-start`, { full: true });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
  await expect(page.getByTestId("verdict")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-green`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-20-verify-green`, { full: true, at: under('[data-testid="verdict"]') });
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
  await expect(page.getByTestId("verdict")).toContainText("1 file is different", { timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-red`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-21-verify-red`, { full: true, at: under('[data-testid="verdict"]') });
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
