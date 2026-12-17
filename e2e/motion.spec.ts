// V3 Task 9a: the motion of design-direction-v3 §7 and the phone polish walk, on the India sample case against the local
// server. NO seal: the one sealing below has its /api/seal request answered in the browser (route.fulfill), so the
// server never sees it and nothing is timestamped or stored; the sealed page it leads to is this device's copy only.
//
// - Pages: a step change (and a Check page change, ?q=) fades main up once: one animation, translateY 8px to 0, 200 ms.
// - The rail: one absolutely placed bar marks the current step and slides to it (a 200 ms `top` transition).
// - The landing: a product shot below the fold starts at opacity 0 and reaches 1 once scrolled into view, once only.
// - Reduced motion: on /, the case home, ?q=mismatch, the sample pack's verify page and while sealing, nothing animates
//   (document.getAnimations() is empty) and every end state is there (the pen's rings drawn, the seal whole).
// - Phone (390x844): every screen of Tasks 2-8 in one walk: v3Audit, coveredByBars, no sideways scroll at 320, the Case
//   details disclosure opens on every case screen that has one, and the bottom bars pad for the safe area.
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { actionBar, answerCheck, checkPage, cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, readStory, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { coveredByBars, v3Audit } from "./helpers/v3";
import { SAMPLE_FILES, SAMPLE_VERIFY_ID } from "../src/lib/sample";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const PETROL = "rgb(12, 85, 99)";

type Fade = { tag: string; keyframes: Array<Record<string, unknown>>; duration: unknown };
type Run = { prop: string; cls: string };
declare global {
  interface Window {
    __fades: Fade[];
    __runs: Run[];
  }
}

/** Records every Element.animate() call and every transition that starts, from the first script on. */
async function record(page: Page) {
  await page.addInitScript(() => {
    window.__fades = [];
    window.__runs = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) {
      window.__fades.push({
        tag: this.tagName.toLowerCase(),
        keyframes: JSON.parse(JSON.stringify(k ?? [])),
        duration: typeof o === "number" ? o : o?.duration,
      });
      return animate.call(this, k, o);
    };
    document.addEventListener(
      "transitionrun",
      (e) => {
        const t = e.target as Element;
        window.__runs.push({ prop: (e as TransitionEvent).propertyName, cls: typeof t.className === "string" ? t.className : "" });
      },
      true,
    );
  });
}
const reset = (page: Page) => page.evaluate(() => ((window.__fades = []), (window.__runs = [])));
const mainFades = (page: Page) => page.evaluate(() => window.__fades.filter((f) => f.tag === "main"));
const railRuns = (page: Page) => page.evaluate(() => window.__runs.filter((r) => r.prop === "top" && /(^|\s)rail-bar(\s|$)/.test(r.cls)));

/** Exactly one fade-up of main for this change: opacity 0 to 1 and translateY 8px to 0 over 200 ms. */
async function oneFade(page: Page, what: string) {
  await expect.poll(async () => (await mainFades(page)).length, { message: `${what}: main fades up`, timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const f = await mainFades(page);
  expect(f, `${what}: one animation`).toHaveLength(1);
  expect(f[0].keyframes, `${what}: the keyframes`).toEqual([
    expect.objectContaining({ opacity: 0, transform: "translateY(8px)" }),
    expect.objectContaining({ opacity: 1, transform: "none" }),
  ]);
  expect(f[0].duration, `${what}: 200 ms`).toBe(200);
}

/** The rail's bar on screen slid to the current step (a `top` transition, 200 ms) and sits on it. */
async function railSlid(page: Page, what: string, step: string) {
  await expect.poll(async () => (await railRuns(page)).length, { message: `${what}: the rail bar slides`, timeout: 10_000 }).toBeGreaterThan(0);
  const bar = page.locator("nav.rail:visible .rail-bar");
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCSS("position", "absolute");
  await expect(bar).toHaveCSS("transition-duration", "0.2s");
  await expect(bar).toHaveCSS("transition-property", /(^|,\s*)top(,|$)/);
  // at rest on the current step's row
  const now = page.locator("nav.rail:visible .rail-steps > li.now");
  await expect(now).toContainText(step);
  await page.waitForTimeout(300);
  const [b, li] = [(await bar.boundingBox())!, (await now.boundingBox())!];
  expect(b.y, `${what}: the bar is on ${step}`).toBeGreaterThanOrEqual(li.y - 1);
  expect(b.y + b.height).toBeLessThanOrEqual(li.y + li.height + 1);
}

let id = "";
/** One page for the case's tests: the sample case lives in this context's IndexedDB. */
let page: Page;
test.beforeAll(async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, timezoneId: "Asia/Kolkata", viewport: DESKTOP });
  page = await ctx.newPage();
  await record(page);
});
test.afterAll(async () => {
  await page?.context().close();
});

test("steps: main fades up once on a step change and on a Check page change; the rail's bar slides", async () => {
  test.setTimeout(300_000);
  await page.setViewportSize(DESKTOP);
  id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const rail = page.locator("nav.rail:visible");

  await reset(page);
  await extract(page, id);
  await oneFade(page, "Evidence to Check");
  await railSlid(page, "Evidence to Check", "Check");

  await reset(page);
  await rail.getByRole("link", { name: "Evidence" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/evidence$`));
  await oneFade(page, "Check to Evidence (rail)");
  await railSlid(page, "Check to Evidence", "Evidence");

  await reset(page);
  await rail.getByRole("link", { name: /^Check/ }).click();
  await page.waitForURL(new RegExp(`/case/${id}/review`));
  await oneFade(page, "Evidence to Check (rail, the kept screen)");
  await railSlid(page, "Evidence to Check (kept)", "Check");

  // a Check page change (?q=): the same fade, once; the rail's bar stays on Check
  for (let i = 0; i < 4 && (await checkPage(page)) === "mismatch"; i++) {
    await reset(page);
    await pickMismatchSide(page, "receipt");
  }
  expect(await checkPage(page)).toBe("numbers");
  await oneFade(page, "?q=mismatch to ?q=numbers");

  // on to the report (a step change through the action bar)
  await answerCheck(page);
  await reset(page);
  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await oneFade(page, "Check to Report");
  await railSlid(page, "Check to Report", "Report");
  await readStory(page, "in");
});

test("the landing: a shot below the fold fades in once, as it enters the viewport", async ({ page }) => {
  await record(page);
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const shot = page.locator('.inview[data-inview="waiting"]').first();
  await expect(shot).toHaveCSS("opacity", "0");
  const handle = await shot.elementHandle();
  await reset(page);
  await shot.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect.poll(() => handle!.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  expect(await handle!.getAttribute("data-inview")).toBe("entered");
  // once only: out of view and back, nothing runs again
  await page.waitForTimeout(400);
  await reset(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);
  await handle!.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(400);
  expect(await handle!.getAttribute("data-inview")).toBe("entered");
  expect(await handle!.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  expect(await page.evaluate(() => window.__runs.filter((r) => /(^|\s)inview(\s|$)/.test(r.cls)).length), "no second fade").toBe(0);
});

/** Nothing animates on the page (finished fill-forwards included) once it settled. */
async function still(page: Page, what: string) {
  await page.waitForTimeout(400);
  const running = await page.evaluate(() => document.getAnimations().map((a) => `${a.constructor.name} ${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? ""}`));
  expect(running, `${what}: nothing animates`).toEqual([]);
}

test("reduced motion: nothing animates and every end state is there", async () => {
  test.setTimeout(240_000);
  expect(id, "the first test opened the case").not.toBe("");
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // the landing: every shot simply there
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await still(page, "/");
  expect(await page.locator(".inview").evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity))).not.toContain("0");

  // the case home: the dial as it is
  await page.goto(`/case/${id}`);
  await expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/);
  await still(page, "case home");

  // Check's first page: the pen's rings drawn in full at once, the note shown
  await page.goto(`/case/${id}/review?q=mismatch`);
  await expect(page.locator('main section[data-beat="mismatch"]:visible')).toHaveCount(1);
  const rings = page.locator("main:visible svg.pen-ring path");
  expect(await rings.count(), "the pen's rings").toBeGreaterThan(0);
  for (const p of await rings.all()) {
    await expect(p).toHaveCSS("visibility", "visible");
    await expect(p).toHaveCSS("stroke-dasharray", "none");
  }
  const note = page.locator("main:visible .pair-note");
  if (await note.count()) await expect(note.first()).toHaveCSS("opacity", "1");
  await still(page, "?q=mismatch");

  // the sample pack's verify page, its own sealed files dropped: the seal whole and petrol at once
  await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(
    SAMPLE_FILES.map((f) => ({ name: f.name, mimeType: f.name.endsWith(".zip") ? "application/zip" : "image/png", buffer: readFileSync(resolve(__dirname, "../public", `.${f.href}`)) })),
  );
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "holds");
  await expect(page.locator("svg.case-seal .seal-edge").first()).toHaveCSS("fill", PETROL);
  await still(page, "verify, unchanged");

  // sealing (carried item 16): the seal request held in the browser, the sealing page still; then answered in the
  // browser (nothing is sealed), the sealed page's seal whole at once
  let answer = () => {};
  const go = new Promise<void>((r) => (answer = r));
  await page.route("**/api/seal", async (route) => {
    await go;
    const now = new Date().toISOString();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ slug: "e2e-not-sealed", tsa: "No authority (e2e)", tsaTime: now, tsr: "", version: 1, packId: "e2e-not-sealed" }) });
  });
  await page.goto(`/case/${id}/report`);
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible({ timeout: 20_000 });
  await actionBar(page).getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("heading", { level: 1, name: "Sealing your evidence" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Sealing progress" }).locator("li").nth(1)).toHaveClass(/(^|\s)now(\s|$)/, { timeout: 20_000 });
  await expect(page.locator("main:visible .progress-steps .now .pi")).toHaveCSS("animation-name", "none");
  await still(page, "sealing");
  answer();
  await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 20_000 });
  await page.unroute("**/api/seal");
  await expect(page.locator('.app-aside svg[viewBox="-52 -52 104 104"] .seal-edge').first()).toHaveCSS("fill", PETROL);
  await still(page, "sealed");
  await page.emulateMedia({ reducedMotion: null });
});

/** true, or what sticks out past the screen's right edge (the widest few shown elements) */
const noSideScroll = (page: Page) =>
  page.evaluate(() => {
    if (document.documentElement.scrollWidth <= window.innerWidth) return true;
    const wide = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join(".")} right=${Math.round(e.getBoundingClientRect().right)}`);
    return `scrollWidth ${document.documentElement.scrollWidth}: ${wide.slice(-6).join(" | ")}`;
  });

/** A rule the shown element matches pads its bottom with env(safe-area-inset-bottom). */
const safeAreaPadded = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => e.checkVisibility());
    if (!el) return `nothing shown matches ${s}`;
    const rules: CSSStyleRule[] = [];
    const walk = (list: CSSRuleList) => {
      for (const r of list) {
        if (r instanceof CSSStyleRule) rules.push(r);
        if ("cssRules" in r && (r as CSSGroupingRule).cssRules?.length) walk((r as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets)
      try {
        walk(sheet.cssRules);
      } catch {
        /* another origin's sheet */
      }
    return rules.some((r) => {
      try {
        return el.matches(r.selectorText) && /padding(-bottom)?:[^;]*safe-area-inset-bottom/.test(r.style.cssText);
      } catch {
        return false;
      }
    });
  }, sel);

test("phone: every screen in one walk at 390, the checks, 320 without sideways scroll, Case details, the safe area", async () => {
  test.setTimeout(480_000);
  expect(id, "the case is sealed on this device by the test before").not.toBe("");
  await page.setViewportSize(PHONE);
  const screens: Array<{ name: string; url: string; ready: () => Promise<void>; details?: boolean }> = [
    { name: "landing", url: "/", ready: () => expect(page.getByRole("heading", { level: 1 })).toBeVisible() },
    { name: "demo", url: "/demo", ready: () => expect(page.getByRole("button", { name: /Start this case$/ }).first()).toBeEnabled({ timeout: 20_000 }) },
    { name: "start", url: "/start", ready: () => expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 }) },
    { name: "cases", url: "/cases", ready: () => expect(page.locator(`main a[href="/case/${id}"]:visible`).first()).toBeVisible({ timeout: 20_000 }) },
    { name: "case home", url: `/case/${id}`, ready: () => expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/), details: true },
    { name: "evidence", url: `/case/${id}/evidence`, ready: () => expect(page.getByRole("list", { name: "Your files" }).getByRole("listitem")).toHaveCount(2, { timeout: 20_000 }), details: true },
    ...(["mismatch", "numbers", "who"] as const).map((q) => ({
      name: `check ${q}`,
      url: `/case/${id}/review?q=${q}`,
      ready: () => expect(page.locator("main section[data-beat]:visible")).toHaveCount(1, { timeout: 20_000 }),
      details: true,
    })),
    { name: "report", url: `/case/${id}/report`, ready: () => expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible({ timeout: 20_000 }), details: true },
    // Seal's case file is "Your seal", in the page under the call row on a phone (Task 7): no disclosure to open
    { name: "sealed", url: `/case/${id}/pack`, ready: () => expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 20_000 }) },
    { name: "verify", url: `/verify/${SAMPLE_VERIFY_ID}`, ready: () => expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 }) },
  ];
  for (const s of screens) {
    await page.setViewportSize(PHONE);
    await page.goto(s.url);
    await s.ready();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await v3Audit(page, `${s.name} 390`);
    expect(await coveredByBars(page), `${s.name} 390: nothing under the bars`).toEqual([]);
    if (s.details) {
      const details = page.locator("details.casefile-m:visible");
      await expect(details, `${s.name}: Case details`).toHaveCount(1);
      await details.locator("summary").click();
      await expect(details).toHaveAttribute("open", "");
      await expect(details.locator("dt").first()).toBeVisible();
      await details.locator("summary").click();
      await expect(details).not.toHaveAttribute("open", "");
    }
    if (await page.locator(".actionbar:visible").count()) expect(await safeAreaPadded(page, ".actionbar-in"), `${s.name}: the action bar's safe area`).toBe(true);
    if (await page.locator("[data-letter-actions]:visible").count()) expect(await safeAreaPadded(page, "[data-letter-actions]"), `${s.name}: the letter's bar's safe area`).toBe(true);
    for (const width of [320, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      expect.soft(await noSideScroll(page), `${s.name} at ${width}: no sideways scroll`).toBe(true);
    }
  }
});

test("tablet: the case's name in the top bar never truncates to nothing (721-1180)", async () => {
  expect(id).not.toBe("");
  await page.goto(`/case/${id}`);
  await expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/);
  for (const width of [721, 768, 820, 900, 1024, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    const name = await page.locator(".topbar:visible .case-name").evaluate((el) => {
      const cs = getComputedStyle(el);
      return { shown: cs.display !== "none", width: el.getBoundingClientRect().width };
    });
    // shown with room for at least a short name ("Meera's case"), or not shown at all (its divider with it)
    if (name.shown) expect(name.width, `${width}: the case's name has room`).toBeGreaterThanOrEqual(80);
    else await expect(page.locator(".topbar:visible .divider")).toBeHidden();
    const bar = await page.locator(".topbar:visible .topbar-in").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(bar, `${width}: nothing in the top bar spills`).toBe(true);
  }
});
