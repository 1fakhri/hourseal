// Taste-9 rulings 1 to 3: from 1080 px every in-case screen is 8 columns of content beside a 4-column rail that holds
// the seal and its one-line status, sticky, and nothing else (no receipt or chat clips). Before sealing the seal is the
// whole generic rosette, faint, one band darker per finished step (never a hollow ring); sealed, the real rosette is the
// rail's hero. Under 1080 the rail is gone and the same seal is a 40 px mark beside the step tabs, and the Sealed screen
// shows a 96 px seal beside its H1. Runs the real extraction and seal (rate limited per session): --workers=1.
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, seal, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata", viewport: { width: 1440, height: 900 } });

/** The right 35% of a 1440 px viewport (x from 936) holds the rail: it starts inside it and spans most of it. */
async function railFillsTheRight(page: Page, screen: string) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const rail = page.getByTestId("evidence-rail");
  await expect(rail, `${screen}: the rail`).toBeVisible();
  const box = (await rail.boundingBox())!;
  const vw = page.viewportSize()!.width;
  const edge = vw * 0.65;
  expect(box.x + box.width, `${screen}: rail right edge`).toBeGreaterThan(edge + 0.5 * (vw - edge));
  expect(Math.min(box.x + box.width, vw) - Math.max(box.x, edge), `${screen}: rail width inside the right 35%`).toBeGreaterThan(0.6 * (vw - edge) - 60);
  expect(box.y, `${screen}: rail top on screen`).toBeLessThan(900 - 120);
  expect(box.height, `${screen}: rail height`).toBeGreaterThan(120);
  // the seal and its one line, then the four steps and the time left (taste-10 ruling 1); no clips
  await expect(rail.locator("figure"), `${screen}: no clips in the rail`).toHaveCount(0);
  await expect(rail.locator(".rail-seal"), `${screen}: one seal`).toHaveCount(1);
  await expect(rail.locator(".rail-seal p"), `${screen}: one status line`).toHaveCount(1);
  await expect(rail.locator(".rail-steps > li"), `${screen}: the four steps`).toHaveCount(4);
  // the time left beside the work; not on the case home, whose hero is the clock itself (R6 review m3)
  if (screen === "case home") await expect(rail.locator(".rail-time"), `${screen}: no second clock`).toHaveCount(0);
  else await expect(rail.locator(".rail-time"), `${screen}: the time left`).toHaveText(/^\d+:\d{2} left in the first hour$/);
  // and the content beside it never runs under it
  // (the evidence step lays its parts in the grid itself: What the AI sees, below the rail's rows, takes the full width)
  const right = await page
    .locator(".case-main:visible")
    .first()
    .evaluate((m, railTop) => {
      const parts = getComputedStyle(m).display === "contents" ? [...m.children].filter((c) => !c.classList.contains("case-full")) : [m];
      return Math.max(...parts.map((c) => c.getBoundingClientRect()).filter((r) => r.height > 0 && r.top < railTop + 2000).map((r) => r.right));
    }, box.y);
  expect(right, `${screen}: content stays left of the rail`).toBeLessThanOrEqual(box.x + 1);
}

/** The building seal at `n` of 3: three faint bands, n of them darkened. */
/** The rail's checklist states, and the same steps as the tabs tick them: the two always agree (R6 review I2). */
async function stepsAre(page: Page, states: string[]) {
  const rail = page.getByTestId("evidence-rail");
  await expect(rail.locator(".rail-steps > li")).toHaveCount(4);
  expect(await rail.locator(".rail-steps > li").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-state")))).toEqual(states);
  const ticked = await page.locator("nav.steps ol > li:visible").evaluateAll((ls) => ls.map((l) => !!l.querySelector("svg")));
  expect(ticked, "the tabs tick the steps the rail calls done").toEqual(states.map((s) => s === "done"));
}

async function sealAt(page: Page, n: number) {
  const rail = page.getByTestId("evidence-rail");
  await expect(rail.locator(`[data-rail-seal="open"] svg[data-rings="${n}"]`)).toBeVisible();
  await expect(rail.locator('[data-rail-seal="open"] svg > g[opacity="0.25"]')).toHaveCount(3);
  await expect(rail.locator("[data-rail-seal=\"open\"] svg > g[data-ring]")).toHaveCount(n);
  await expect(rail.locator(".rail-seal p")).toHaveText(`${n} of 3 steps done`);
}

test("every in-case screen at 1440 x 900 has the seal on the right, building per step; under 1080 a 40 px mark", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await railFillsTheRight(page, "evidence");
  await sealAt(page, 0);

  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await railFillsTheRight(page, "case home");

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, 2);
  await extract(page, id);
  await railFillsTheRight(page, "check");
  await sealAt(page, 1);
  // the checklist: Evidence done, Check now (this screen), Report and Seal to do
  await stepsAre(page, ["done", "now", "todo", "todo"]);

  await confirmAll(page, id);
  await railFillsTheRight(page, "report");
  await sealAt(page, 2);
  // sticky under the header, a short laptop screen included
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator(".case-rail-in:visible")).toHaveCSS("position", "sticky");
  await page.setViewportSize({ width: 1440, height: 900 });
  // under 1080: no rail, the seal as a 40 px mark beside the step line, in the same state
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("evidence-rail")).toBeHidden();
  const mark = page.locator(".steps-seal:visible svg");
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute("data-rings", "2");
  expect((await mark.boundingBox())!.width).toBe(40);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".steps-seal:visible")).toHaveCount(0);
  await stepsAre(page, ["done", "done", "now", "todo"]);
  // a revisited earlier step: Evidence is the screen's own step (now), Check is done, as the tabs say
  await page.goto(`/case/${id}/evidence`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await stepsAre(page, ["now", "done", "todo", "todo"]);
  await sealAt(page, 1);
  // the Seal screen before sealing: the tabs tick Report, and so do the rail and its seal (R6 review I2)
  await page.goto(`/case/${id}/pack`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await stepsAre(page, ["done", "done", "done", "now"]);
  await sealAt(page, 3);

  await page.goto(`/case/${id}/report`);
  await expect(page.getByRole("button", { name: "Seal my evidence pack" })).toBeVisible();
  await seal(page, id);
  await railFillsTheRight(page, "seal");
  // sealed: the real rosette is the rail's hero, with its one line
  await expect(page.getByTestId("evidence-rail").locator(".rail-seal-hero")).toBeVisible();
  await expect(page.getByTestId("evidence-rail")).toContainText("Sealed with a DigiCert timestamp");
  await expect(page.locator(".sealed-seal:visible")).toHaveCount(0);

  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("evidence-rail")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("evidence-rail")).toBeHidden();
  // the 96 px seal beside the H1, above the fold, and the mark in the step bar
  const big = page.locator(".sealed-seal:visible");
  await expect(big).toBeVisible();
  const b = (await big.boundingBox())!;
  expect(b.width).toBe(96);
  expect(b.y + b.height).toBeLessThan(844);
  await expect(page.locator(".steps-seal:visible svg")).toBeVisible();
});

test("Indonesia: the rail is the seal only on every screen", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await railFillsTheRight(page, "evidence");
  await extract(page, id);
  await railFillsTheRight(page, "check");
  await confirmAll(page, id);
  await railFillsTheRight(page, "report");
  await sealAt(page, 2);
  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await railFillsTheRight(page, "case home");
});
