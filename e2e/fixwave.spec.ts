// The fix wave of 15 Dec 2026 (pitch/video/VIDEO-NOTES.md "Product findings while capturing"), on the production build
// with the rules filling the case (the local server has no working AI key). At 1280x720 and 390x844:
// - Extract: once pressed, the progress list is on the first screen (the page brings it into view), not below the fold.
// - Evidence -> Check: no blank loading frame (the top bar without the case's name and clock) in between.
// - What the AI sees: the receipt's labels never wrap ("Paid to" on one line in both lists).
// - Check: the pen rings never cross a neighbouring word.
// - Verify: the title keeps its date together; on a broken seal "Confirmed" is ink (petrol only for a seal that holds),
//   no stock alert icon beside "1 file is different", and the sealed file a different file was compared with says so.
// - /demo: the India card's chat bubble shows the time the sample chat itself will show.
// SHOTS_DIR=<folder> also saves a screenshot of every screen checked (the fix wave's before/after frames).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, demoFilesReady, pickMismatchSide, startDemo, actionBar } from "./helpers/coreLoop";
import { SAMPLE_FILES, SAMPLE_VERIFY_ID } from "../src/lib/sample";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const SHOTS = process.env.SHOTS_DIR;
const PETROL = "rgb(12, 85, 99)";
const SIZES = [
  { w: 1280, h: 720 },
  { w: 390, h: 844 },
] as const;

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

/** The distinct line tops a node's text is laid out on. */
async function lines(page: Page, selector: string): Promise<number[]> {
  return page.evaluate((sel) => {
    return [...document.querySelectorAll(sel)]
      .filter((el) => (el as HTMLElement).checkVisibility())
      .map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
      });
  }, selector);
}

/** Records, frame by frame, whether a case screen's loading frame (BareShell: the plain top bar and a skeleton) shows. */
async function watchLoadingFrames(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: string[] };
    w.__frames = [];
    const tick = () => {
      const sk = [...document.querySelectorAll('[role="status"][aria-label="Loading your case"], [role="status"][aria-label="Loading what we found"]')].find((e) =>
        (e as HTMLElement).checkVisibility(),
      );
      if (sk) w.__frames.push(`${location.pathname.split("/").at(-1)}: ${sk.getAttribute("aria-label")}`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** Text of words outside each pen ring whose glyph boxes the ring's box overlaps. */
async function ringCrossings(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const ring of document.querySelectorAll<HTMLElement>('section[data-beat="mismatch"] .ringed')) {
      if (!ring.checkVisibility()) continue;
      const svg = ring.querySelector("svg.pen-ring")!.getBoundingClientRect();
      const box = ring.closest(".bub, .receipt, [data-artefact]") ?? ring.parentElement!;
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (ring.contains(n) || !n.textContent!.trim()) continue;
        const text = n.textContent!;
        // word by word: a ring may sit beside a word, never over one
        for (const m of text.matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index!);
          r.setEnd(n, m.index! + m[0].length);
          for (const g of r.getClientRects()) {
            // the glyphs' own height, not the line box: the middle 70 % of the rect
            const top = g.top + g.height * 0.15;
            const bottom = g.bottom - g.height * 0.15;
            if (Math.min(g.right, svg.right) - Math.max(g.left, svg.left) > 1 && Math.min(bottom, svg.bottom) - Math.max(top, svg.top) > 1) {
              out.push(`${ring.id}: "${m[0]}"`);
              break;
            }
          }
        }
      }
    }
    return out;
  });
}



for (const { w, h } of SIZES) {
  test(`${w}: extract shows its progress on the first screen, Check opens with no loading frame, labels and rings`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: w, height: h });
    const id = await startDemo(page, "India");
    await demoFilesReady(page, 2);

    // What the AI sees: every receipt label on one line, in both lists
    const panel = page.locator("section.ai-sees");
    await expect(panel).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await panel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await shot(page, `ai-sees-${w}`);
    const dts = await lines(page, "section.ai-sees .receipt-rows dt");
    expect(dts.length).toBeGreaterThan(0);
    expect(dts.every((n) => n === 1), `receipt labels on one line: ${dts}`).toBe(true);

    // Extract: hold the answer a moment so the progress can be seen
    await page.route("**/api/extract", async (route) => {
      await new Promise((r) => setTimeout(r, 4000));
      await route.continue();
    });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await watchLoadingFrames(page);
    await actionBar(page).getByRole("button", { name: "Extract the details" }).click();
    const list = page.getByRole("list", { name: "Extraction progress" });
    await expect(list).toBeVisible();
    await page.waitForTimeout(1200);
    await shot(page, `extract-progress-${w}`);
    const box = await list.boundingBox();
    const barTop = await actionBar(page).evaluate((b) => b.getBoundingClientRect().top);
    expect(box!.y, "the progress list starts on screen").toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, "the progress list ends above the action bar").toBeLessThanOrEqual(barTop + 1);

    // Evidence -> Check: straight to the question, never the loading frame
    await page.waitForURL(new RegExp(`/case/${id}/review`), { timeout: 60_000 });
    await expect(page.locator('section[data-beat="mismatch"]:visible')).toHaveCount(1, { timeout: 20_000 });
    const frames = await page.evaluate(() => (window as unknown as { __frames: string[] }).__frames);
    expect(frames, "loading frames between Evidence and Check").toEqual([]);

    // Check: the pen rings sit round the amounts without crossing a word
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    });
    await page.waitForTimeout(400);
    await shot(page, `check-mismatch-${w}`);
    expect(await ringCrossings(page)).toEqual([]);
    // the slip's labels stay on one line, and no value runs past the slip's edge
    expect((await lines(page, 'section[data-beat="mismatch"] .pair .receipt-rows span:first-child')).every((n) => n === 1)).toBe(true);
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('section[data-beat="mismatch"] .pair .receipt')]
        .filter((r) => r.checkVisibility())
        .flatMap((r) => {
          const edge = r.getBoundingClientRect().right;
          return [...r.querySelectorAll(".receipt-rows span")].filter((x) => x.getBoundingClientRect().right > edge + 0.5).map((x) => x.textContent);
        }),
    );
    expect(overflow, "receipt values past the slip's edge").toEqual([]);
    // the case file pane: a long value (the live AI read two UPI IDs from the chat) wraps inside the pane
    const paneOverflow = await page.evaluate(() => {
      const pane = [...document.querySelectorAll<HTMLElement>(".casefile")].find((p) => p.checkVisibility());
      if (!pane) return [];
      const dd = [...pane.querySelectorAll<HTMLElement>(".kv div")].find((d) => d.querySelector("dt")?.textContent === "Paid to")?.querySelector<HTMLElement>("dd > span");
      if (dd) dd.textContent = "rbi.safecustody@oksbi, mcc.verifydesk@ybl";
      const edge = pane.getBoundingClientRect().right;
      return [...pane.querySelectorAll(".kv dd span")].filter((x) => x.getBoundingClientRect().right > edge + 0.5).map((x) => x.textContent);
    });
    expect(paneOverflow, "case file values past the pane's edge").toEqual([]);

    // the last question, "Make my report" waiting: disabled, still legible (3:1 for its text)
    await pickMismatchSide(page, "receipt");
    await actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
    const make = actionBar(page).getByRole("button", { name: "Make my report" });
    await expect(make).toBeDisabled();
    await shot(page, `check-who-${w}`);
    const ratio = await make.evaluate((b) => {
      const cs = getComputedStyle(b);
      const rgb = (s: string) => s.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
      const lum = (c: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      const [a, z] = [lum(rgb(cs.color)), lum(rgb(cs.backgroundColor))];
      return (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05);
    });
    expect(ratio, "disabled Make my report text").toBeGreaterThanOrEqual(3);
  });
}

test.describe("verify", () => {
  test.use({ baseURL: process.env.SAMPLE_BASE_URL ?? process.env.V3_BASE_URL ?? "http://localhost:3000" });

  for (const { w, h } of SIZES) {
    test(`${w}: the title keeps its date together; a broken seal has no petrol, no stock icon, and names what it compared`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
      await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
      await page.evaluate(() => document.fonts.ready);
      await shot(page, `verify-record-${w}`);
      // "15 Dec 2026" on one line, wherever the title breaks
      const date = await page.getByTestId("pack-title").evaluate((el) => {
        const m = /\d{1,2}\s\w{3}\s\d{4}/.exec(el.textContent!.replace(/ /g, " "))!;
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let at = 0;
        const tops = new Set<number>();
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const len = n.textContent!.length;
          const s = Math.max(m.index - at, 0);
          const e = Math.min(m.index + m[0].length - at, len);
          if (s < e) {
            const r = document.createRange();
            r.setStart(n, s);
            r.setEnd(n, e);
            for (const x of r.getClientRects()) if (x.width > 0) tops.add(Math.round(x.top));
          }
          at += len;
        }
        return tops.size;
      });
      expect(date, "the sealed date on one line").toBe(1);

      // a copy of the sealed receipt with its last byte changed: different from the sealed file
      const bytes = readFileSync(join(__dirname, "../public/sample/receipt-1.png"));
      bytes[bytes.length - 1] ^= 0xff;
      await page.getByLabel("Choose files to check").setInputFiles({ name: "receipt-1-edited.png", mimeType: "image/png", buffer: bytes });
      const verdict = page.getByTestId("verdict");
      await expect(verdict).toHaveAttribute("data-verdict", "different", { timeout: 20_000 });
      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await page.waitForTimeout(300);
      await shot(page, `verify-broken-${w}`, true);
      await expect(page.getByTestId("stamp")).toHaveText("Confirmed");
      const stamp = await page.getByTestId("stamp").evaluate((el) => getComputedStyle(el).color);
      expect(stamp, "Confirmed beside a broken seal is not petrol").not.toBe(PETROL);
      expect(stamp).toBe("rgb(11, 12, 15)");
      // no stock alert icon in a red circle beside the verdict
      await expect(verdict.locator("svg.icon")).toHaveCount(0);
      // the sealed file the dropped one was compared with: not "Not checked yet"
      const sealed = page.getByRole("region", { name: "Sealed files" });
      const receiptRow = sealed.getByRole("row").filter({ hasText: SAMPLE_FILES[0].name });
      await expect(receiptRow).not.toContainText("Not checked yet");
      await expect(receiptRow).toContainText("receipt-1-edited.png");
      // the one sealed file nothing was compared with still says so
      await expect(sealed.getByRole("row").filter({ hasText: SAMPLE_FILES[1].name })).toContainText("Not checked yet");
    });
  }
});

test.describe("demo chooser", () => {
  for (const { w, h } of SIZES) {
    test(`${w}: the India card's bubble shows the sample chat's own time`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto("/demo");
      const time = page.locator(".dc-art .bub time");
      await expect(time).toHaveText(/^\d{1,2}:\d{2} [AP]M$/, { timeout: 20_000 });
      await shot(page, `demo-${w}`);
      // the line "I have transferred ₹50,000 just now" is 11 minutes before a case opened now (lib/demo/timeline)
      const expected = await page.evaluate(() => {
        const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 11 * 60_000);
        return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
      });
      await expect(time).toHaveText(expected);
    });
  }
});
