// Task 10b: the core loop Evidence -> Review -> Report -> Pack, end to end on the production build with the real
// dev Supabase, the real /api/extract (Gemini; when it falls back to the rules provider the assertions still hold:
// they check behaviour, not the provider) and the real /api/seal (RFC 3161 TSA).
// Run with --workers=1 (shared anonymous session; extract and seal are rate limited per session).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { assertNoRawIdentifiers } from "../src/lib/privacy/detect";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { contrastFailures } from "./helpers/contrast";
import { actionBar, addEvidence, answerCheck, checkAiSees, checkPage, cleanupCoreCases, confirmAll, demo, extract, readStory, seal, startFromLanding, pickMismatchSide } from "./helpers/coreLoop";

// the demo chat's callback number, read from the fixture (UI gate 2 m19, U3): never a magic string
const DEMO_PHONE = /Call back on (\+91 [\d ]+\d)\./.exec(readFileSync(resolve(__dirname, "../src/lib/chat/__fixtures__/android-in.txt"), "utf8"))![1];

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession(); // a full run opens more cases than one session may in an hour
test.afterAll(cleanupCoreCases);
// each case in its own country's zone (pinned, so a test machine's zone never shifts the chat times)
test.use({ timezoneId: "Asia/Kolkata" });
// CORE_NO_EXTRA_SEAL=1: the a11y and mobile walks stop before their seal (the V3 acceptance allows two local seals)
const NO_EXTRA_SEAL = process.env.CORE_NO_EXTRA_SEAL === "1";

test("core loop India", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startFromLanding(page, "India");
  await addEvidence(page, id, ["in-chat.zip", "in-receipt.png"], "Meera Iyer");
  await checkAiSees(page, ["418297365012", "rbi.safecustody@oksbi", "50100482916375", "secure.helpdesk.mh@okaxis"]);
  await extract(page, id);

  // the planted mismatch, its own page (V3 T5): the receipt says ₹49,999, the chat ₹50,000, side by side and ringed
  const beat = page.locator('section[data-beat="mismatch"]:visible');
  await expect(beat).toHaveAttribute("data-state", "open");
  await expect(beat.locator(".q-label")).toHaveText(/doesn't match|don't match/);
  const amount = beat.locator('[data-mismatch="amount"]');
  await expect(amount.getByRole("heading", { level: 1 })).toHaveText("Your receipt says ₹49,999. In the chat, you said you sent ₹50,000.");
  await expect(amount.getByRole("group", { name: "Your receipt, as we read it" })).toContainText("₹49,999"); // the receipt
  await expect(amount.locator("mark")).toHaveText(/50,000/); // the chat bubble, the amount ringed
  await expect(page.getByRole("button", { name: /Matches the screenshot/ })).toHaveCount(0);
  // the answers are radio rows under the question; the action bar's Continue waits for one
  await expect(amount.getByRole("group", { name: "Which did you pay?" })).toBeVisible();
  await expect(amount.getByRole("radio", { name: "₹50,000, as in the chat" })).toBeVisible();
  await expect(amount.getByRole("radio", { name: "Neither. I'll type the amount" })).toBeVisible();
  const go = actionBar(page).getByRole("button", { name: "Continue" });
  await expect(go).toBeDisabled();
  await amount.getByRole("radio", { name: "₹49,999, as on the receipt" }).check();
  await go.click();
  // answered: the numbers page says what was chosen (after any other difference)
  await answerCheckUntil(page, "numbers");
  await expect(page.getByText("Using ₹49,999 from your receipt. The chat said ₹50,000; your report page says so.").first()).toBeVisible();
  await answerCheck(page);
  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByText("You used ₹49,999 from your receipt. The chat said ₹50,000.")).toBeVisible();
  // the bank letter carries the story: it can't be copied until the story is read (sealing never waits on it)
  await expect(page.getByRole("button", { name: "Copy the letter" })).toBeDisabled();
  await readStory(page);
  await expect(page.getByRole("button", { name: "Copy the letter" })).toBeEnabled();

  // the call block on the report is the script itself, its call button in its header (taste-9 ruling 6)
  const card = page.getByRole("region", { name: "Say this to the 1930 operator" });
  await expect(card).toBeVisible();
  await expect(card.getByText(/418297365012/)).toBeVisible();
  await expect(card.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  await expect(page.getByRole("link", { name: /Open cybercrime\.gov\.in/ })).toHaveAttribute("rel", "noopener noreferrer");

  const pack = await seal(page, id);
  // the verify link in "Your seal" (V3 T7: the whole link is the way to the verify page)
  const open = page.getByTestId("pack-verify-link");
  await expect(open).toHaveAttribute("href", new RegExp(`/verify/${pack.public_slug}$`));

  // the verify link opens, and the original receipt checks as unchanged
  await page.goto(`/verify/${pack.public_slug}`);
  await expect(page.getByRole("heading", { level: 1, name: "Check sealed evidence" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(demo("in-receipt.png"));
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged");
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  ownSession();
  test("core loop Indonesia", async ({ page }) => {
    test.setTimeout(300_000);
    const id = await startFromLanding(page, "Indonesia");
    await addEvidence(page, id, ["id-chat.zip", "id-receipt-1.png", "id-receipt-2.png"], "Dewi Lestari");
    await checkAiSees(page, ["0231847562", "7712 0100 9834 105", "0812-3456-7890", "PT Verifikasi Aman"], "[ACC-1]");
    await extract(page, id);
    await confirmAll(page, id);

    // one IASC form per victim -> suspect account pair
    const tabs = page.getByRole("tablist", { name: /IASC forms/ });
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await tabs.getByRole("tab").nth(1).click();
    const second = page.getByRole("tabpanel");
    await expect(second.getByText("0231847562").first()).toBeVisible();
    await expect(second.getByText(/Compressed to|Already under/).first()).toBeVisible({ timeout: 20_000 });
    // the website is a line action over the forms; Seal is the action bar's one primary at desktop (V3 T6, ruling R5)
    const site = page.getByRole("main").getByRole("link", { name: /^Open the IASC website/ });
    await expect(site, "one website button on the report").toHaveCount(1);
    await expect(site).toHaveAttribute("target", "_blank");
    await expect(site).toHaveClass(/(^|\s)btn-line(\s|$)/);
    await expect(actionBar(page).getByRole("button", { name: "Seal my evidence pack" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);

    await seal(page, id);
    await expect(page.getByTestId("pack-files").getByRole("listitem")).toHaveCount(3);
  });
});

test("privacy: no request to any host but our origin + Supabase carries a raw identifier", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  const supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
  const ours = new URL(baseURL!).origin;
  const requests: Request[] = [];
  page.on("request", (r) => requests.push(r));

  const id = await startFromLanding(page, "India");
  await addEvidence(page, id, ["in-chat.zip", "in-receipt.png"], "Meera Iyer");
  // the demo chat names "Inspector Rathore" and shows a masked Aadhaar ("4821 XXXX 9034"): both are labels now
  await checkAiSees(page, ["418297365012", "Rathore", "4821 XXXX 9034", "XXXX 9034"]);
  await extract(page, id);

  const RAW = ["418297365012", "rbi.safecustody@oksbi", "50100482916375", DEMO_PHONE, DEMO_PHONE.replace(/\D/g, ""), "mcc.verifydesk", "secure.helpdesk.mh@okaxis", "Meera", "Rohan Verma", "Rathore", "XXXX 9034"];
  const extracts = requests.filter((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/extract");
  expect(extracts.length).toBeGreaterThan(0);
  for (const r of requests) {
    const url = new URL(r.url());
    if (url.protocol === "data:" || url.protocol === "blob:") continue;
    expect([ours, supabase], r.url()).toContain(url.origin);
    const body = r.postDataBuffer();
    if (!body) continue;
    const text = body.toString("utf8");
    for (const v of RAW) expect(text, `${r.method()} ${url.pathname}`).not.toContain(v);
    if (url.pathname.startsWith("/api/")) {
      // no image or zip bytes ever go to our API
      const magic = body.subarray(0, 4).toString("hex");
      expect(["89504e47", "504b0304"], url.pathname).not.toContain(magic);
      expect(magic.startsWith("ffd8"), url.pathname).toBe(false);
      expect(r.headers()["content-type"] ?? "").toMatch(/^application\/json/);
    }
  }
  for (const r of extracts) {
    const json = JSON.parse(r.postData()!);
    // everything but the case id (a random UUID such as "84866905-6b94-…" trips the 9-digit rule on its own about
    // 14% of the time; it is ours, not the user's, and the server guards only chat, receipt and victimSender)
    const { caseId: _caseId, ...content } = json;
    void _caseId;
    expect(() => assertNoRawIdentifiers(JSON.stringify(content))).not.toThrow();
    for (const v of [json.chat, ...Object.values(json.receipt as Record<string, string>)]) expect(() => assertNoRawIdentifiers(v)).not.toThrow();
    expect(json.victimSender).toMatch(/^\[NAME-\d+\]$/);
  }
});

test("privacy: one-time codes, Aadhaar, PAN and titled names never reach /api/extract", async ({ page }) => {
  test.setTimeout(180_000);
  // the request is captured and answered here: this checks what leaves the device, not the AI
  const bodies: string[] = [];
  await page.route("**/api/extract", async (route) => {
    bodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Service busy, try again" }) });
  });
  const id = await startFromLanding(page, "India");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const chat = [
    "20/11/2026, 21:38 - Asha Rao: Sir, is this the bank?",
    "20/11/2026, 21:40 - Bank Desk: This is Inspector Rathore Singh from CBI. Mr. Sharma from your branch referred you.",
    "20/11/2026, 21:41 - Bank Desk: Your Aadhaar 4821 XXXX 9034 and PAN BNZPM2501F are linked to the case.",
    "20/11/2026, 21:42 - Bank Desk: Send me the OTP now.",
    "20/11/2026, 21:43 - Asha Rao: OTP 482915",
    "20/11/2026, 21:44 - Bank Desk: Kode verifikasi 774411 juga. Pak Budi Santoso and Ibu Sari will call you.",
  ].join("\n");
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles({ name: "WhatsApp Chat with Bank Desk.txt", mimeType: "text/plain", buffer: Buffer.from(chat) });
  await page.getByRole("radio", { name: "Asha Rao" }).check();
  const RAW = ["482915", "774411", "4821", "9034", "BNZPM2501F", "Rathore", "Sharma", "Budi", "Santoso", "Sari", "Asha"];
  await checkAiSees(page, RAW, "[OTP-1]");
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect.poll(() => bodies.length, { timeout: 30_000 }).toBeGreaterThan(0);
  for (const b of bodies) {
    const json = JSON.parse(b);
    // the chat and receipt values (the case id is a random UUID: short digit strings could occur in it by chance)
    const sent = JSON.stringify([json.chat, json.receipt, json.victimSender ?? ""]);
    for (const v of RAW) expect(sent, v).not.toContain(v);
    expect(() => assertNoRawIdentifiers(json.chat)).not.toThrow();
    expect(json.chat).toMatch(/\[OTP-\d+\]/);
    expect(json.chat).toMatch(/\[AADHAAR-\d+\]/);
    expect(json.chat).toMatch(/\[PAN-\d+\]/);
    expect(json.chat).toMatch(/Inspector \[NAME-\d+\]/);
  }
  void id;
});

test("evidence minors: how-to open with tabs, fingerprint on expand, consent folds once seen, no button under the progress", async ({ page }) => {
  test.setTimeout(120_000);
  // the AI step answers slowly and then fails: the progress state can be looked at, and nothing is extracted
  await page.route("**/api/extract", async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Service busy, try again" }) });
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("gh-consent-seen"));
  const id = await startFromLanding(page, "India");
  await page.goto(`/case/${id}/evidence`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  // the first time: the data note in full; how to export is open on an empty case, one phone at a time
  await expect(page.locator('[data-consent="full"]')).toBeVisible();
  const how = page.locator("details", { hasText: "How to export a WhatsApp chat" });
  await expect(how).toHaveAttribute("open", "");
  const tabs = how.getByRole("tablist", { name: "Your phone" });
  await expect(tabs.getByRole("tab")).toHaveText(["iPhone", "Android"]);
  await expect(tabs.getByRole("tab", { name: "iPhone" })).toHaveAttribute("aria-selected", "true");
  await expect(how.getByRole("tabpanel")).toContainText("Scroll down, tap Export Chat, then Without Media.");
  await tabs.getByRole("tab", { name: "Android" }).click();
  await expect(how.getByRole("tabpanel")).toContainText("Tap the three dots at the top right, then More, then Export chat.");
  await expect(how.getByRole("tabpanel")).not.toContainText("Scroll down, tap Export Chat");

  const name = "WhatsApp Chat with Vikram Das and the Fake Bank Desk.txt";
  const chat = ["20/11/2026, 21:38 - Asha Rao: Sir, is this the bank?", "20/11/2026, 21:40 - Bank Desk: Send me the OTP now."].join("\n");
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(chat) });
  await page.getByRole("radio", { name: "Asha Rao" }).check();
  const row = page.getByRole("list", { name: "Your files" }).getByRole("listitem").first();
  // one line, shortened in the middle: the extension stays, the full name is the tooltip
  await expect(row.locator(`[title="${name}"]`)).toHaveText(name);
  const nameBox = await row.locator(`[title="${name}"]`).boundingBox();
  expect(nameBox!.height).toBeLessThan(30);
  // "Fingerprint saved"; the hash only on expand
  await expect(row.getByText(/[0-9a-f]{8}…/)).toHaveCount(0);
  const fp = row.getByRole("button", { name: `Fingerprint saved for ${name}`, exact: true });
  await expect(fp).toHaveText(`Fingerprint saved for ${name}`);
  await expect(fp.locator(".sr-only")).toHaveText(` for ${name}`); // the file name is for screen readers only
  await fp.click();
  await expect(fp).toHaveAttribute("aria-expanded", "true");
  await expect(row.locator("code")).toHaveText(/^[0-9a-f]{64}$/);
  // with files: how to export folds away, and so does the data note
  await expect(how).not.toHaveAttribute("open", "");
  await expect(page.locator('[data-consent="short"]')).toBeVisible();

  // extracting: the steps are the progress, with the time it takes; no disabled button under them
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await expect(page.getByText("This takes about 10 seconds.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Extract the details" })).toHaveCount(0);
  // it failed: the button is back to try again
  await expect(page.getByRole("button", { name: "Extract the details" })).toBeEnabled({ timeout: 20_000 });

  // seen once: on the next visit the note is one line that opens to the full text
  await page.reload();
  const short = page.locator('[data-consent="short"]');
  await expect(short).toBeVisible();
  // the word follows the screen (taste-7 ruling 5): "device" on a laptop (this test's 1280 px), "phone" under 1080
  expect(page.viewportSize()!.width).toBeGreaterThanOrEqual(1080);
  await expect(short.locator(":scope > summary")).toHaveText(/^Your files stay on this device\. Numbers and most names are hidden from the AI\./);
  await short.locator(":scope > summary").click();
  await expect(short.getByText(/^Your chat and screenshots stay on this device\. We never upload them\.$/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(short.locator(":scope > summary")).toHaveText(/^Your files stay on this phone\. Numbers and most names are hidden from the AI\./);
  await expect(short.getByText(/^Your chat and screenshots stay on this phone\. We never upload them\.$/)).toBeVisible();
});

test("evidence on a phone: the touch wording and a sticky Extract", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: "Asia/Kolkata" });
  const page = await ctx.newPage();
  const id = await startFromLanding(page, "India");
  await page.goto(`/case/${id}/evidence`);
  await expect(page.getByRole("heading", { name: "Choose your chat export and screenshots" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Drop your chat export and payment screenshots" })).toHaveCount(0);
  // the one primary action stays on screen at the bottom
  const bar = page.locator("[data-sticky-bar]").filter({ has: page.getByRole("button", { name: "Extract the details" }) });
  await expect(bar).toHaveCSS("position", "sticky");
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(844 + 1);
  expect(box.y + box.height).toBeGreaterThan(844 - 4);
  await ctx.close();
});

/** Answers every difference with the receipt's side (one page, one at a time), up to the numbers page. */
async function useReceiptForEveryMismatch(page: Page) {
  await answerCheckUntil(page, "numbers");
}

/** Answers each difference with the receipt's side until the Check page `to` shows. */
async function answerCheckUntil(page: Page, to: "numbers") {
  for (let i = 0; i < 10 && (await checkPage(page)) === "mismatch"; i++) {
    const kind = await page.locator('section[data-beat="mismatch"]:visible [data-mismatch]').getAttribute("data-mismatch");
    await pickMismatchSide(page, "receipt");
    await expect(page.locator(`section[data-beat="mismatch"]:visible [data-mismatch="${kind}"]`)).toHaveCount(0);
  }
  expect(await checkPage(page)).toBe(to);
}

async function audit(page: Page, label: string) {
  await page.waitForTimeout(900); // let transitions and the field fill (group by group) settle
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await contrastFailures(page), label).toEqual([]);
}
/** axe + contrast at 1440 and at 390 for the screen on display. */
async function auditBoth(page: Page, label: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await audit(page, `${label} 1440`);
  await page.setViewportSize({ width: 390, height: 844 });
  await audit(page, `${label} 390`);
}

test("a11y: axe 0 + contrast sweep on evidence, review, report, pack at 1440 and 390", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startFromLanding(page, "India");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await auditBoth(page, "evidence-empty");
  await page.goto(`/case/${id}`);
  await addEvidence(page, id, ["in-chat.zip", "in-receipt.png"], "Meera Iyer");
  await checkAiSees(page, []);
  await auditBoth(page, "evidence-files");
  await page.setViewportSize({ width: 1440, height: 900 });
  await extract(page, id);
  await auditBoth(page, "review");
  await page.setViewportSize({ width: 1440, height: 900 });
  // each beat open in turn: the numbers (with the folded mismatch line), then who you paid
  await useReceiptForEveryMismatch(page);
  await auditBoth(page, "review numbers");
  await page.setViewportSize({ width: 1440, height: 900 });
  await actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(page.locator('section[data-beat="suspects"]:visible')).toHaveAttribute("data-state", "open");
  await auditBoth(page, "review suspects");
  await page.setViewportSize({ width: 1440, height: 900 });
  await confirmAll(page, id);
  await auditBoth(page, "report");
  if (NO_EXTRA_SEAL) return; // the V3 acceptance runs: only the India and Indonesia core loops seal
  await seal(page, id);
  await auditBoth(page, "pack");
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  ownSession();
  test("mobile 390px no horizontal scroll", async ({ page }) => {
    test.setTimeout(300_000);
    const noScroll = async (label: string) => {
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(200);
        const wide = await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            // a tab row scrolls sideways on a phone by design (the report's documents, V3 T6): its tabs may run past the edge
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5 && !el.closest(".tabs"))
            .slice(-4)
            .map((el) => `${el.tagName}.${(el as HTMLElement).className.toString().slice(0, 60)} "${(el.textContent ?? "").slice(0, 40)}" ${Math.round(el.getBoundingClientRect().right)}`),
        );
        const sw = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        expect(wide, `${label} at ${width}: elements wider than the screen ${sw}`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label} at ${width}`).toBe(true);
      }
      await page.setViewportSize({ width: 390, height: 844 });
    };
    const id = await startFromLanding(page, "India");
    await addEvidence(page, id, ["in-chat.zip", "in-receipt.png"], "Meera Iyer");
    await checkAiSees(page, []);
    await noScroll("evidence");
    await extract(page, id);
    // mobile review: "See the whole receipt" opens the screenshot in a sheet
    await noScroll("review");
    await page.locator('section[data-beat="mismatch"]:visible').getByRole("button", { name: "See the whole receipt" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await noScroll("review source sheet");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await useReceiptForEveryMismatch(page);
    await noScroll("review numbers");
    await confirmAll(page, id);
    await noScroll("report");
    // U6 item 3: before the call is logged, the phone's one filled action is "Call 1930", in the bar that stays at the
    // bottom of the screen; Seal waits in the page as a secondary button. Once the call is logged, Seal is the bar's.
    await page.evaluate(() => window.scrollTo(0, 0));
    const filledNow = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main a, main button, .actionbar a, .actionbar button")]
          .filter((el) => el.classList.contains("btn-primary") && el.checkVisibility())
          .map((el) => (el.textContent ?? "").trim()),
      );
    const callBar = page.locator("[data-sticky-bar]").filter({ visible: true });
    await expect(callBar.getByRole("link", { name: "Call 1930" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
    expect(await filledNow(), "filled primary actions on the India report before the call").toEqual(["Call 1930"]);
    await expect(page.getByRole("button", { name: "Seal my evidence pack" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Seal my evidence pack" })).not.toHaveClass(/(^|\s)btn-primary(\s|$)/);
    let bar = (await callBar.boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(845);
    expect(bar.y + bar.height).toBeGreaterThan(840);
    await page.getByRole("button", { name: "I've called 1930" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    // Seal: now the one filled action, in the bar
    const sealBtn = page.getByRole("button", { name: "Seal my evidence pack" });
    await expect(sealBtn).toHaveCount(1);
    await expect(sealBtn).toHaveClass(/(^|\s)btn-primary(\s|$)/);
    expect(await filledNow(), "filled primary actions on the India report after the call").toEqual(["Seal my evidence pack"]);
    bar = (await page.locator("[data-sticky-bar]").filter({ has: sealBtn }).boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(845);
    expect(bar.y + bar.height).toBeGreaterThan(840);
    if (NO_EXTRA_SEAL) return; // the V3 acceptance runs: only the India and Indonesia core loops seal
    await seal(page, id);
    await noScroll("pack");
  });
});
