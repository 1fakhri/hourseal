// Test-only: the core-loop walk (landing -> start -> evidence -> review -> report -> pack) shared by the e2e
// tests and the screenshot spec. Never imported by app code.
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { assertNoRawIdentifiers } from "../../src/lib/privacy/detect";
import { admin, awaitOpenedCase, cleanupCases, localCase, shareSession, trackCase, UUID_RE } from "./cases";
import { utcText } from "./seal";

export const demo = (n: string) => resolve(__dirname, "../../public/demo", n);
// on-device OCR first downloads its engine and language data (about 6 MB); on a slow link, raise E2E_OCR_WAIT_MS
const OCR_WAIT_MS = Number(process.env.E2E_OCR_WAIT_MS) || 90_000;
const opened: string[] = [];

/** Removes the packs and cases this worker opened (packs first: they reference the case). */
export async function cleanupCoreCases() {
  if (opened.length) await admin().from("packs").delete().in("case_id", opened);
  opened.length = 0;
  await cleanupCases();
}

/** landing -> "I just got scammed" -> /start -> open the case. */
export async function startFromLanding(page: Page, country: "India" | "Indonesia") {
  await shareSession(page);
  await page.goto("/");
  await page.getByRole("link", { name: "I just got scammed" }).first().click(); // the nav's (the hero and the closing repeat it)
  await expect(page).toHaveURL(/\/start$/);
  const submit = page.getByRole("button", { name: "Open my case" });
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await page.locator("label").filter({ has: page.getByText(country, { exact: true }) }).click();
  await page.locator("label").filter({ has: page.getByText("I'm the victim", { exact: true }) }).click();
  await submit.click();
  const id = await awaitOpenedCase(page);
  opened.push(id);
  return id;
}

/** Drops files on the evidence step and waits until every file has been read on the device. */
export async function addEvidence(page: Page, id: string, files: string[], me: string) {
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page).toHaveURL(new RegExp(`/case/${id}/evidence$`));
  await expect(page.getByRole("heading", { level: 1, name: "Add your evidence" })).toBeVisible();
  const choose = page.getByRole("button", { name: "Choose files", exact: true });
  await expect(choose).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles(files.map(demo));
  const list = page.getByRole("list", { name: "Your files" });
  await expect(list.getByRole("listitem")).toHaveCount(files.length);
  // OCR runs on the device: wait until every receipt says what it read
  await expect(list.getByText(/Reading|Getting the receipt reader|Starting the receipt reader/)).toHaveCount(0, { timeout: OCR_WAIT_MS });
  await page.getByRole("radio", { name: me }).check();
}

/**
 * The "What the AI sees" panel after the token morph: the "Sent to the AI" pane has labels, never a raw identifier,
 * and its counter equals the distinct labels in it. The "On your phone" pane is the before: it shows the real values
 * (on this device only). Desktop width: both panes are on screen.
 */
export async function checkAiSees(page: Page, raw: string[], token = "[UPI-1]") {
  const panel = page.getByRole("region", { name: "What the AI sees" });
  const sent = panel.getByTestId("ai-sent");
  // in any view, before the morph too, the sent column's page text is the labels: the struck real values are drawn by
  // CSS only (U8 item 1, mock-judge round 1: a screenshot taken without scrolling showed them, and the text held them)
  const readNow = async () => {
    const t = await sent.innerText();
    expect(t).toContain(token);
    for (const r of raw) expect(t).not.toContain(r);
  };
  await readNow();
  await panel.scrollIntoViewIfNeeded(); // the morph starts when the panel comes into view (or after a fallback delay)
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  await readNow();
  await expect(sent.getByText(token, { exact: true }).first()).toBeVisible();
  const text = (await sent.textContent()) ?? "";
  expect(text).not.toMatch(/\d{9,}/);
  for (const r of raw) expect(text).not.toContain(r);
  // every message as the AI gets it, one bubble at a time (the pane's whole textContent glues one bubble's time to
  // the next bubble's words, "attached)20 Nov, 10:06 PM[NAME-2]Verification", into shapes that are in no message)
  const bubbles = await panel.getByTestId("ai-chat").locator("[data-bubble]").allInnerTexts();
  expect(bubbles.length).toBeGreaterThan(0);
  for (const b of bubbles) expect(() => assertNoRawIdentifiers(b), b).not.toThrow();
  // the counter matches what is visibly hidden
  const distinct = new Set(text.match(/\[[A-Z]+-\d+\]/g) ?? []).size;
  await expect(panel.getByTestId("ai-hidden-count")).toHaveText(distinct === 1 ? "1 detail hidden" : `${distinct} details hidden`);
  // the before: the phone pane keeps the real values (a value from a second receipt, which is not sent, is in neither)
  const phone = (await panel.getByTestId("ai-phone").textContent()) ?? "";
  if (raw.length) expect(raw.some((r) => phone.includes(r))).toBe(true);
  expect(phone).not.toContain(token);
}

/** A device slot (IndexedDB) of this case, for diagnostics. */
export async function slot(page: Page, id: string, key: string): Promise<unknown> {
  return page.evaluate(
    ([caseId, k]) =>
      new Promise((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction("slots").objectStore("slots").get([caseId, k]);
          get.onsuccess = () => res((get.result as { value?: unknown } | undefined)?.value ?? null);
          get.onerror = () => rej(get.error);
        };
      }),
    [id, key] as const,
  );
}

/** A file of this case as stored on the device (the demo's files are made in the browser), for setInputFiles. */
export async function localFile(page: Page, id: string, name: string): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const b64 = await page.evaluate(
    ([caseId, n]) =>
      new Promise<string>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction("files").objectStore("files").index("caseId").getAll(caseId);
          all.onsuccess = async () => {
            const f = (all.result as Array<{ name: string; blob: Blob }>).find((x) => x.name === n);
            if (!f) return rej(new Error("no such file"));
            const bytes = new Uint8Array(await f.blob.arrayBuffer());
            let bin = "";
            for (const x of bytes) bin += String.fromCharCode(x);
            res(btoa(bin));
          };
          all.onerror = () => rej(all.error);
        };
      }),
    [id, name] as const,
  );
  return { name, mimeType: name.endsWith(".zip") ? "application/zip" : "image/png", buffer: Buffer.from(b64, "base64") };
}

/**
 * A chat the person adds, dated days 1 to 12 of a month, reads either way: the screen asks which comes first (Extract
 * waits for the answer). Answers "Day first", as the fixtures were written, when asked. Never needed on the demo
 * path: the sample chats are read day first (extract() asserts the question is absent there).
 */
export async function answerDateOrder(page: Page) {
  const dayFirst = page.getByRole("button", { name: /^Day first/ });
  if (await dayFirst.count()) {
    await dayFirst.click();
    await expect(dayFirst).toHaveCount(0);
  }
}

export async function extract(page: Page, id: string) {
  // the demo's own sample chat never asks (a chat the person added to a demo case still may)
  const sample = (await localCase(page, id))?.isDemo && !((await slot(page, id, "chat")) as { ambiguous?: boolean } | null)?.ambiguous;
  if (sample) await expect(page.getByRole("button", { name: /^Day first/ })).toHaveCount(0);
  else await answerDateOrder(page);
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 120_000 });
  // Check is one question per page (V3 T5): the first page's question is the page's H1
  await expect(page.locator("main section[data-beat]:visible")).toHaveCount(1, { timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  console.log(`extraction: provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`);
  return x?.result.provider;
}

/** The action bar on screen (cacheComponents keeps earlier screens, hidden, in the page). */
export const actionBar = (page: Page) => page.locator(".actionbar:visible");

/** The Check page on screen: "mismatch", "numbers" or "suspects" (its section's data-beat). */
export async function checkPage(page: Page): Promise<string | null> {
  const sec = page.locator("main section[data-beat]:visible");
  await expect(sec).toHaveCount(1);
  return sec.getAttribute("data-beat");
}

/**
 * Answers the difference on screen with one side: its radio ("₹49,999, as on the receipt"), then the action bar's
 * Continue (which waits for an answer). Several differences are asked one after another on the same page.
 */
export async function pickMismatchSide(page: Page, side: "receipt" | "chat") {
  const q = page.locator('section[data-beat="mismatch"]:visible [data-mismatch]');
  const at = () => page.locator("main section[data-beat]:visible h1").first().textContent();
  const before = await at();
  await q.getByRole("radio", { name: side === "receipt" ? /, as on the receipt$/ : /, as in the chat$/ }).check();
  await actionBar(page).getByRole("button", { name: "Continue" }).click();
  // the next difference, or the next page, is on screen before anything reads the page again
  await expect.poll(at).not.toBe(before);
}

/**
 * Answers the Check step the way a careful user would, page by page (V3 T5: one question per page): the receipt's side
 * of each difference, the receipt's numbers as a group, a possible case number as not the scammer's and every other
 * detail as the scammer's. Each answer is waited on. Ends on "Who did you pay?" with "Make my report" enabled.
 */
export async function answerCheck(page: Page) {
  for (let i = 0; i < 60; i++) {
    const beat = await checkPage(page);
    if (beat === "mismatch") {
      // one difference shows at a time ("Difference 1 of 2"): wait for this one to go
      const kind = await page.locator('section[data-beat="mismatch"]:visible [data-mismatch]').getAttribute("data-mismatch");
      await pickMismatchSide(page, "receipt");
      await expect(page.locator(`section[data-beat="mismatch"]:visible [data-mismatch="${kind}"]`)).toHaveCount(0);
    } else if (beat === "numbers") {
      const open = page.locator('section[data-beat="numbers"]:visible');
      // "How much did you send here?" (an amountless "I have transferred"): the first choice, the receipt's amount
      // when a receipt backs the row (the Indonesia demo's "Sudah saya transfer.")
      const asks = open.getByRole("group", { name: "How much did you send here?" });
      for (let k = 0; k < (await asks.count()); k++) {
        const ask = asks.nth(k);
        if (await ask.locator('button[aria-pressed="true"]').count()) continue;
        await ask.getByRole("button").first().click();
        await expect(ask.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
      }
      await actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
      await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveCount(0);
    } else if (beat === "suspects") {
      const open = page.locator('section[data-beat="suspects"]:visible');
      const names = open.locator("[data-ai-names]").getByRole("button", { name: /^(None of these is|The others aren't) the scammer's$/ });
      const ask = open.locator('[data-suspect][data-choice="none"]');
      if (await names.count()) {
        await names.click();
        await expect(open.locator('[data-ai-names] [data-choice="none"]')).toHaveCount(0);
      } else if (await ask.count()) {
        const row = ask.first();
        const key = await row.getAttribute("data-suspect");
        const caseLike = (await row.getByText("This may be a case number").count()) > 0;
        await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
        await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
      } else break;
    } else break;
  }
  await expect(actionBar(page).getByRole("button", { name: "Make my report" })).toBeEnabled();
}

/** The report step's story card: read the story and the chronology (or, without the AI, write the story first). */
// each country's own story (UI gate 2, B3: an Indonesian case never carries the India story)
const STORY = {
  in: "It started when a man called me saying he was from the CBI. He said I was under digital arrest and made me pay.",
  id: "Saya dihubungi orang yang mengaku CS Bank Nusantara. Ia meminta kode OTP lalu menyuruh saya mentransfer biaya verifikasi.",
};

export async function readStory(page: Page, country?: "in" | "id") {
  // only an India report has the 1930 script ("Say this to the 1930 operator", taste-9 ruling 6); guessing from the word "IASC" put the Indonesian story
  // on an India case (the U4 frame u4-in-13-report: U5 fix round 1, Minor 5). Callers that know the country pass it.
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  // once read, the card is an ink notice ("You've read your story and chronology."): nothing left to do (V3 T6)
  const done = page.locator("#story.story-read");
  await expect(card.or(done)).toBeVisible();
  if (await done.count()) return;
  // guessed only once the report has rendered (a guess before it put the Indonesian story in an India letter: R3 review)
  const c = country ?? ((await page.getByRole("region", { name: "Say this to the 1930 operator" }).count()) ? "in" : "id");
  const seal = page.getByRole("button", { name: "Seal my evidence pack" });
  if (!(await card.getByText("Needs you").count())) return;
  await expect(seal).toBeEnabled(); // sealing never waits on the story: the seal covers the files, not the prose
  const write = card.getByRole("button", { name: "Save my story" });
  if (await write.count()) {
    await card.getByLabel("What happened").fill(STORY[c]);
    await write.click();
  }
  const read = card.getByRole("button", { name: /^I've read (?:it|the chronology)$/ });
  if (await read.count()) await read.click();
  await expect(card.getByText("Needs you")).toHaveCount(0);
  await expect(seal).toBeEnabled();
}

/** Answers the Check step, makes the report, then reads the story there. */
export async function confirmAll(page: Page, id: string) {
  await answerCheck(page);
  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  // India's "Your report", Indonesia's "Report to IASC" (V3 T6, report-id.html)
  await expect(page.getByRole("heading", { level: 1, name: /^(Your report|Report to IASC)$/ })).toBeVisible();
  // the case's own country, never a guess from the page (R3 review: the India letter got the Indonesian story)
  const country = (await localCase(page, id))?.country as "in" | "id" | undefined;
  await readStory(page, country);
}

export async function seal(page: Page, id: string) {
  await page.getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible();
  await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 60_000 });
  const { data } = await admin().from("packs").select("tsa_time, public_slug, version").eq("case_id", id).order("version");
  expect(data).toHaveLength(1);
  await expect(page.getByTestId("pack-tsa-time")).toContainText(utcText(data![0].tsa_time as string));
  return data![0] as { tsa_time: string; public_slug: string; version: number };
}


/** /demo -> choose a tile -> the evidence step of a fresh demo case. `fresh` keeps the no-session sign-in path. */
export async function startDemo(page: Page, tile: "India" | "Indonesia", { fresh = false }: { fresh?: boolean } = {}) {
  await shareSession(page, fresh);
  await page.goto("/demo");
  // the case's title names its country ("A digital-arrest scam in India, …"), then the action
  const button = page.getByRole("button", { name: new RegExp(`in ${tile},`) });
  await expect(button).toBeEnabled({ timeout: 20_000 });
  await button.click();
  await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 30_000 });
  const id = page.url().match(UUID_RE)![0];
  trackCase(id);
  opened.push(id);
  return id;
}

/**
 * The sample files appear on their own and are read on the device; the judge presses "Extract the details". They must
 * be listed in 50 s (the screen gives up at 40 s, DEMO_FILES_TIMEOUT_MS, and says so). `retry` (only the production
 * finals shoot, R6 review I3): when the screen shows its failure, press its own "Try again" once, as a person would, and
 * record it in the annotations and the console. Off by default, so every other spec fails on a demo that does not
 * load. Nothing listed and no failure shown is a product bug (the screen must show one or the other) and always fails.
 */
export async function demoFilesReady(page: Page, count: number, { retry = false }: { retry?: boolean } = {}) {
  const list = page.getByRole("list", { name: "Your files" });
  const items = list.getByRole("listitem");
  try {
    await expect(items).toHaveCount(count, { timeout: 50_000 });
  } catch (x) {
    const listed = await items.count();
    const tryAgain = page.getByRole("alert").getByRole("button", { name: "Try again" }).first();
    const failed = await tryAgain.isVisible();
    if (!retry || !failed) throw x;
    const note = `demo files not listed after 50 s (${listed}/${count}, the screen showed its failure): pressed Try again`;
    test.info().annotations.push({ type: "demo-files-retry", description: note });
    console.warn(`[demoFilesReady] ${note} on ${page.url()}`);
    await tryAgain.click();
    await expect(items).toHaveCount(count, { timeout: 50_000 });
  }
  await expect(list.getByText(/Reading|Getting the receipt reader|Starting the receipt reader/)).toHaveCount(0, { timeout: OCR_WAIT_MS });
}
