// V3 Task 6: the report for India (1930 and cybercrime.gov.in) and Indonesia (IASC) on the v3 system, from
// build/mockups-v3/report-in.html and report-id.html. One sample case per country (the demo-case budget is 60 an hour per
// IP), walked to the report through Check; nothing is sealed here.
// Review Focus 3: at 320, 390 and 1440 (and 768, 1024) no sideways scroll, no text under a row's action, no `.summary dd`
// wider than its row, and the tab rows scroll instead of wrapping off the screen.
import { expect, test, type Page } from "@playwright/test";
import { actionBar, answerCheck, cleanupCoreCases, demoFilesReady, extract, readStory, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { textUnderActions } from "./helpers/contrast";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** A sample case, extracted, Check answered, then "Make my report". */
async function toReport(page: Page, tile: "India" | "Indonesia"): Promise<string> {
  await page.setViewportSize(DESKTOP);
  const id = await startDemo(page, tile);
  await demoFilesReady(page, tile === "India" ? 2 : 3);
  await extract(page, id);
  await answerCheck(page);
  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  return id;
}

/** Text in a summary row that paints under the row's own Copy (Review Focus 3; textUnderActions reads list items). */
async function textUnderCopy(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const row of document.querySelectorAll<HTMLElement>("main .summary > div")) {
      if (!row.checkVisibility()) continue;
      const act = row.querySelector<HTMLElement>(":scope > .act");
      if (!act?.checkVisibility()) continue;
      const parts: DOMRect[] = [...act.querySelectorAll("svg")].map((s) => s.getBoundingClientRect());
      const w = document.createTreeWalker(act, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent!.trim() || n.parentElement!.closest(".sr-only")) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        parts.push(...r.getClientRects());
      }
      const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement!;
        if (!n.textContent!.trim() || el.closest(".act, .sr-only") || !el.checkVisibility()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const t of range.getClientRects())
          if (parts.some((a) => Math.min(t.right, a.right) - Math.max(t.left, a.left) > 2 && Math.min(t.bottom, a.bottom) - Math.max(t.top, a.top) > 2)) {
            out.push(`"${n.textContent!.trim().slice(0, 30)}" under Copy`);
            break;
          }
      }
    }
    return out;
  });
}

/** Review Focus 3 at the viewport's width. */
async function focus3(page: Page, label: string) {
  await page.waitForTimeout(250);
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => (el as HTMLElement).checkVisibility?.() && el.getBoundingClientRect().right > window.innerWidth + 0.5 && !el.closest(".tabs"))
      .slice(-4)
      .map((el) => `${el.tagName}.${String((el as HTMLElement).className).slice(0, 50)} ${Math.round(el.getBoundingClientRect().right)}`),
  );
  expect(wide, `${label}: elements wider than the screen`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no sideways scroll`).toBe(true);
  expect(await textUnderActions(page), `${label}: text under an action`).toEqual([]);
  expect(await textUnderCopy(page), `${label}: text under a summary row's Copy`).toEqual([]);
  const dd = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main .summary dd")]
      .filter((d) => d.checkVisibility())
      .filter((d) => {
        const row = d.parentElement!.getBoundingClientRect();
        const r = d.getBoundingClientRect();
        return d.scrollWidth > d.clientWidth + 1 || r.right > row.right + 0.5 || r.left < row.left - 0.5;
      })
      .map((d) => (d.textContent ?? "").trim().slice(0, 40)),
  );
  expect(dd, `${label}: a summary value wider than its row`).toEqual([]);
  // the tab rows: one line each tab, the row inside the screen, scrolling (not wrapping) when it is wider
  const tabs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main .tabs")]
      .filter((t) => t.checkVisibility())
      .map((t) => {
        const r = t.getBoundingClientRect();
        const items = [...t.children].map((c) => c.getBoundingClientRect());
        const tops = new Set(items.map((i) => Math.round(i.top)));
        const lineH = parseFloat(getComputedStyle(t.children[0]).lineHeight) || 22;
        return {
          inside: r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
          oneRow: tops.size === 1,
          oneLine: items.every((i) => i.height < 48 + lineH),
          scrolls: t.scrollWidth <= t.clientWidth + 1 || ["auto", "scroll"].includes(getComputedStyle(t).overflowX),
        };
      }),
  );
  for (const t of tabs) expect(t, `${label}: a tab row`).toEqual({ inside: true, oneRow: true, oneLine: true, scrolls: true });
}

async function focus3All(page: Page, label: string) {
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 720 ? 900 : 844 });
    await focus3(page, `${label} ${width}`);
  }
  await page.setViewportSize(DESKTOP);
}

async function audits(page: Page, label: string) {
  for (const v of [DESKTOP, PHONE]) {
    await page.setViewportSize(v);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await v3Audit(page, `${label} ${v.width}`);
    expect(await coveredByBars(page), `${label} ${v.width}: covered by the bars`).toEqual([]);
  }
  await page.setViewportSize(DESKTOP);
}

test("India report: the 1930 script, the portal answers, the bank letter on A4 and What's due", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await toReport(page, "India");
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();

  // the story waits to be read: the card first
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect(card).toBeVisible();
  await expect(page.locator("main .notice").filter({ hasText: "You've read your story and chronology." })).toHaveCount(0);

  // the documents' tab row: in-page anchors, the first one current
  const nav = page.getByRole("navigation", { name: "Your documents" });
  await expect(nav.getByRole("link")).toHaveText(["1930 call script", "cybercrime.gov.in", "Bank letter"]);
  await expect(nav.getByRole("link", { name: "1930 call script" })).toHaveAttribute("aria-current", "true");

  // Step 1: the script, an ordered list
  const call = page.getByRole("region", { name: "Say this to the 1930 operator" });
  await expect(call.locator(".label")).toHaveText("Step 1");
  const script = call.locator("ol.script > li");
  await expect(script.first()).toHaveText(/^I was cheated of ₹49,999/);
  await expect(call.getByRole("button", { name: "Copy the script" })).toBeVisible();

  // Step 2: the portal's answers as summary rows, each value with its Copy
  const portal = page.getByRole("region", { name: "Register on cybercrime.gov.in" });
  await expect(portal.locator(".label")).toHaveText("Step 2");
  await expect(portal.getByRole("link", { name: /Open cybercrime\.gov\.in/ })).toHaveAttribute("rel", "noopener noreferrer");
  await expect(portal.getByRole("heading", { level: 3 })).toHaveText(["Transaction details", "Suspect details", "What happened"]);
  const rows = portal.locator("dl.summary > div");
  expect(await rows.count()).toBeGreaterThan(6);
  const utr = rows.filter({ has: page.getByText("Transaction ID / UTR", { exact: true }) });
  await expect(utr.locator("dd:not(.act)")).toContainText("418297365012");
  await expect(utr.getByRole("button", { name: "Copy Transaction ID / UTR" })).toBeVisible();

  // Step 3: the bank letter on an A4 sheet, on a canvas well, with the one paper shadow
  const letter = page.locator("#letter");
  await expect(letter.locator(".label")).toHaveText("Step 3");
  const sheet = letter.locator(".a4");
  await expect(sheet).toBeVisible();
  const look = await sheet.evaluate((el) => {
    const probe = document.createElement("div");
    probe.style.boxShadow = "var(--shadow-paper)";
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).boxShadow;
    probe.remove();
    return { shadow: getComputedStyle(el).boxShadow, want, well: getComputedStyle(el.parentElement!).backgroundColor };
  });
  expect(look.shadow).toBe(look.want);
  expect(look.well).toBe("rgb(244, 245, 247)");

  // the case file is What's due
  const due = page.getByRole("complementary", { name: "What's due" });
  await expect(due.locator("dt")).toHaveText([/^Call 1930$/, /^Register on cybercrime\.gov\.in$/, /^Letter to /, /^Seal your evidence$/]);

  // the action bar at 1440: Seal is its one primary, with the time note
  const bar = actionBar(page);
  await expect(bar.getByRole("button", { name: "Seal my evidence pack" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await expect(bar.locator(".count")).toHaveText("Sealing fixes your files and answers with an independent timestamp.");
  await expect(bar.getByRole("link", { name: "Back" })).toHaveAttribute("href", `/case/${id}`);

  // the tab row follows the reader: the letter's tab is current once the letter is in view
  await nav.getByRole("link", { name: "Bank letter" }).click();
  await expect(nav.getByRole("link", { name: "Bank letter" })).toHaveAttribute("aria-current", "true");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));

  // 390: the urgent action holds the bar (ruling R5): Call 1930 before the call is logged, Seal waits in the page
  await page.setViewportSize(PHONE);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(bar.getByRole("link", { name: "Call 1930" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await expect(bar.getByRole("button", { name: "Seal my evidence pack" }), "Seal is not in the phone bar yet").toBeHidden();
  for (const b of await portal.getByRole("button", { name: /^Copy/ }).all()) {
    const box = (await b.boundingBox())!;
    expect(box.height, `${await b.getAttribute("aria-label") ?? await b.textContent()}: 48 px`).toBeGreaterThanOrEqual(47.5);
  }
  // while the letter fills the screen, its own Copy and Download are the sticky row
  await letter.locator(".a4").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(bar).toBeHidden();
  const own = letter.locator("[data-letter-actions]");
  await expect(own.getByRole("button", { name: "Copy the letter" })).toBeVisible();
  const ownBox = (await own.boundingBox())!;
  expect(ownBox.y + ownBox.height).toBeLessThanOrEqual(845);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(bar).toBeVisible();
  await page.setViewportSize(DESKTOP);

  await focus3All(page, "India, story unread");
  await audits(page, "India report, story unread");

  // read: the card becomes an ink notice with Edit
  await readStory(page, "in");
  const read = page.locator("main .notice").filter({ hasText: "You've read your story and chronology." });
  await expect(read).toBeVisible();
  await expect(read.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(card).toHaveCount(0);

  // after the call is logged, Seal holds the phone's bar
  await page.setViewportSize(PHONE);
  await call.getByRole("button", { name: "I've called 1930" }).click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(bar.getByRole("button", { name: "Seal my evidence pack" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await page.setViewportSize(DESKTOP);
  // the case file is the pane at desktop (a closed disclosure on a phone): the call is still its first row, now done
  await expect(due.locator("dt").first()).toHaveText("Call 1930");
  await expect(due.locator("dd").first()).toContainText(/^Called at /);

  await focus3All(page, "India, read");
  await audits(page, "India report, read");
});

/**
 * A pack record on the device for this case, as if version 1 were sealed (it never is: nothing is sent anywhere). `changed`:
 * the sealed details differ from the report's now (the UTR), so the report changed after sealing.
 */
async function seedSealedPack(page: Page, id: string, changed: boolean) {
  await page.evaluate(
    ([caseId, changedNow]) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction(["cases", "files", "slots"], "readwrite");
          const slots = tx.objectStore("slots");
          const cases = tx.objectStore("cases");
          const fileIds: string[] = [];
          tx
            .objectStore("files")
            .index("caseId")
            .openCursor(IDBKeyRange.only(caseId)).onsuccess = (e) => {
            const cur = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
            if (cur) {
              fileIds.push((cur.value as { id: string }).id);
              cur.continue();
              return;
            }
            slots.get([caseId, "fields"]).onsuccess = (g) => {
              const fields = (((g.target as IDBRequest).result as { value?: { key: string; value: string }[] } | undefined)?.value ?? []).map((f) =>
                changedNow && f.key === "payment.ref" ? { ...f, value: "000000000000" } : f,
              );
              const at = new Date().toISOString();
              const pack = { version: 1, packId: "e2e-seeded", slug: "e2e-seeded", tsa: "Seeded TSA", tsaTime: at, tsr: "", sha256: "", manifest: {}, fieldsSalt: "", fileIds, fields, rendered: {}, sealedAt: at };
              slots.put({ caseId, key: "packs", isMap: false, value: [pack] });
              cases.get(caseId).onsuccess = (c) => cases.put({ ...((c.target as IDBRequest).result as object), status: "sealed" });
            };
          };
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    [id, changed] as const,
  );
}

// T6 fix round 1: after sealing, the report says what the seal is and keeps the way to the sealed pack; once the report
// changed, the bar offers the next version and the notice still links the sealed one. Seeded on the device, never sealed.
test("sealed, then changed: the next version in the bar, the sealed pack one tap away", async ({ page }) => {
  test.setTimeout(240_000);
  const id = await toReport(page, "India");
  await readStory(page, "in");

  await seedSealedPack(page, id, true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible({ timeout: 20_000 });
  const state = page.locator("main .seal-state");
  await expect(state).toContainText("Your report changed after sealing");
  await expect(state).toContainText("You changed your report after you sealed version 1. Seal again to add the change as version 2. Version 1 stays valid.");
  await expect(state.getByRole("link", { name: "Open your sealed pack" })).toHaveAttribute("href", `/case/${id}/pack`);
  const bar = actionBar(page);
  await expect(bar.getByRole("link", { name: "Seal version 2" })).toHaveAttribute("href", `/case/${id}/pack?next=1`);
  await expect(bar.getByRole("link", { name: "Seal version 2" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await audits(page, "India report, changed after sealing");

  // sealed and unchanged: the sealed line and its body; the bar's primary opens the pack
  await seedSealedPack(page, id, false);
  await page.reload();
  await expect(state).toContainText("Your evidence is sealed");
  await expect(state).toContainText("Download the PDF, or share the link anyone can use to check it.");
  await expect(bar.getByRole("link", { name: "Open your sealed pack" })).toHaveAttribute("href", `/case/${id}/pack`);
  await expect(page.getByRole("link", { name: /^Seal version/ })).toHaveCount(0);
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  test("Indonesia report: one IASC form per scammer's account, step by step", async ({ page }) => {
    test.setTimeout(300_000);
    await toReport(page, "Indonesia");
    await expect(page.getByRole("heading", { level: 1, name: "Report to IASC" })).toBeVisible();
    await readStory(page, "id");

    const tabs = page.getByRole("tablist", { name: "IASC forms, one per scammer's account" });
    await expect(tabs.getByRole("tab")).toHaveText(["Form 1, BRI account 4105", "Form 2, BCA account 7562"]);
    const bar = actionBar(page);
    await expect(bar.locator(".count")).toHaveText("Form 1 of 2");
    await expect(bar.getByRole("button", { name: "Seal my evidence pack" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);

    const panel = page.getByRole("tabpanel");
    const steps = panel.locator("ol.formsteps > li");
    await expect(steps).toHaveCount(5);
    await expect(steps.locator(".fs-h .k")).toHaveText(["Step 1", "Step 2", "Step 3", "Step 4", "Step 5"]);
    await expect(steps.first().locator(".fs-h h3")).toHaveText(/^Data Pelapor\s*Reporter$/);
    await expect(steps.first().locator(".fs-h h3 span")).toHaveText("Reporter");
    await expect(panel.getByRole("link", { name: "Download image for IASC" }).first()).toBeVisible({ timeout: 20_000 });
    const kronologi = panel.locator("dl.summary > div").filter({ has: page.locator("dt", { hasText: /^Kronologi Kejadian/ }) });
    await expect(kronologi.locator("dd:not(.act)")).toHaveText(/WIB: [\s\S]{80,}/);

    await focus3All(page, "Indonesia form 1");
    await audits(page, "Indonesia report form 1");

    await tabs.getByRole("tab", { name: "Form 2, BCA account 7562" }).click();
    await expect(bar.locator(".count")).toHaveText("Form 2 of 2");
    await expect(page.getByRole("tabpanel").getByText("0231847562").first()).toBeVisible();

    // 390: "Open the IASC website" holds the bar until every form is marked filed
    await page.setViewportSize(PHONE);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(bar.getByRole("link", { name: /^Open the IASC website/ })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
    await expect(bar.getByRole("button", { name: "Seal my evidence pack" }), "Seal is not in the phone bar yet").toBeHidden();
    await page.setViewportSize(DESKTOP);

    await focus3All(page, "Indonesia form 2");
    await audits(page, "Indonesia report form 2");
  });
});
