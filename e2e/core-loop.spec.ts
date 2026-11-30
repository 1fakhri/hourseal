// Task 10b: the core loop Evidence -> Review -> Report -> Pack, end to end on the production build with the real
// dev Supabase, the real /api/extract (Gemini; when it falls back to the rules provider the assertions still hold:
// they check behaviour, not the provider) and the real /api/seal (RFC 3161 TSA).
// Run with --workers=1 (shared anonymous session; extract and seal are rate limited per session).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { assertNoRawIdentifiers } from "../src/lib/privacy/detect";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { contrastFailures } from "./helpers/contrast";
import { addEvidence, answerCheck, checkAiSees, cleanupCoreCases, confirmAll, demo, extract, readStory, seal, startFromLanding } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession(); // a full run opens more cases than one session may in an hour
test.afterAll(cleanupCoreCases);
// each case in its own country's zone (pinned, so a test machine's zone never shifts the chat times)
test.use({ timezoneId: "Asia/Kolkata" });

test("core loop India", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startFromLanding(page, "India");
  await addEvidence(page, id, ["in-chat.zip", "in-receipt.png"], "Meera Iyer");
  await checkAiSees(page, ["418297365012", "rbi.safecustody@oksbi", "50100482916375", "secure.helpdesk.mh@okaxis"]);
  await extract(page, id);

  // the planted mismatch, first and open: the receipt says ₹49,999, the chat ₹50,000, side by side, two choices
  const beat = page.locator('section[data-beat="mismatch"]');
  await expect(beat).toHaveAttribute("data-state", "open");
  await expect(beat.getByRole("heading", { level: 2 })).toHaveText(/doesn't match|don't match/);
  const amount = beat.locator('[data-mismatch="amount"]');
  await expect(amount.getByText("Your receipt says ₹49,999. In the chat, you said you sent ₹50,000.")).toBeVisible();
  await expect(amount.getByRole("img", { name: /receipt screenshot/ })).toBeVisible(); // the receipt crop
  await expect(amount.locator("mark")).toHaveText(/50,000/); // the chat bubble, the amount ringed
  await expect(page.getByRole("button", { name: /Matches the screenshot/ })).toHaveCount(0);
  await expect(amount.getByRole("button", { name: "Use ₹50,000 (chat)" })).toBeVisible();
  await amount.getByRole("button", { name: "Use ₹49,999 (receipt)" }).click();
  // resolved: one line, and the report will mention it
  await expect(page.getByText("Using ₹49,999 from your receipt. The chat said ₹50,000; we'll mention it in your report.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Everything's right: make my report" })).toBeDisabled();
  await answerCheck(page);
  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByText("You used ₹49,999 from your receipt. The chat said ₹50,000.")).toBeVisible();
  // the bank letter carries the story: it can't be copied until the story is read (sealing never waits on it)
  await expect(page.getByRole("button", { name: "Copy letter" })).toBeDisabled();
  await readStory(page);
  await expect(page.getByRole("button", { name: "Copy letter" })).toBeEnabled();

  const card = page.getByRole("region", { name: "Say this first" });
  await expect(card).toBeVisible();
  await expect(card.getByText(/418297365012/)).toBeVisible();
  await expect(card.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  await expect(page.getByRole("link", { name: /Open cybercrime\.gov\.in/ })).toHaveAttribute("rel", "noopener noreferrer");

  const pack = await seal(page, id);
  const open = page.getByRole("link", { name: /Open verify page/ });
  await expect(open).toHaveAttribute("href", new RegExp(`/verify/${pack.public_slug}$`));

  // the verify link opens, and the original receipt checks as unchanged
  await page.goto(`/verify/${pack.public_slug}`);
  await expect(page.getByRole("heading", { level: 1, name: "Check sealed evidence" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(demo("in-receipt.png"));
  await expect(page.getByText("Unchanged since sealing")).toBeVisible({ timeout: 20_000 });
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  ownSession();
  test("core loop Indonesia", async ({ page }) => {
    test.setTimeout(300_000);
    const id = await startFromLanding(page, "Indonesia");
    await addEvidence(page, id, ["id-chat.zip", "id-receipt-1.png", "id-receipt-2.png"], "Dewi Lestari");
    await checkAiSees(page, ["0231847562", "7712 0098 341", "0812-3456-7890", "PT Verifikasi Aman"], "[ACC-1]");
    await extract(page, id);
    await confirmAll(page, id);

    // one IASC form per victim -> suspect account pair
    const tabs = page.getByRole("tablist", { name: /IASC forms/ });
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await tabs.getByRole("tab").nth(1).click();
    const second = page.getByRole("tabpanel");
    await expect(second.getByText("0231847562").first()).toBeVisible();
    await expect(second.getByText(/Compressed to|Already under/).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: /Open IASC/ }).first()).toHaveAttribute("target", "_blank");

    await seal(page, id);
    await expect(page.getByText("Files sealed (3)")).toBeVisible();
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

  const RAW = ["418297365012", "rbi.safecustody@oksbi", "50100482916375", "9876543210", "secure.helpdesk.mh@okaxis", "Meera", "Rohan Verma", "Rathore", "XXXX 9034"];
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
  while (await page.locator("[data-mismatch]").count()) {
    const n = await page.locator("[data-mismatch]").count();
    await page.locator('section[data-beat="mismatch"]').getByRole("button", { name: /\(receipt\)$/ }).click();
    await expect(page.locator("[data-mismatch]")).toHaveCount(n - 1);
  }
  await auditBoth(page, "review numbers");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('section[data-beat="numbers"]').getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(page.locator('section[data-beat="suspects"]')).toHaveAttribute("data-state", "open");
  await auditBoth(page, "review suspects");
  await page.setViewportSize({ width: 1440, height: 900 });
  await confirmAll(page, id);
  await auditBoth(page, "report");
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
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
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
    // mobile review: "See source" opens the source in a sheet
    await noScroll("review");
    await page.locator('section[data-beat="mismatch"] [data-mismatch]').first().getByRole("button", { name: /\(receipt\)$/ }).click();
    await page.locator('section[data-beat="numbers"]').getByRole("button", { name: /^See source for/ }).first().click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await noScroll("review source sheet");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await confirmAll(page, id);
    await noScroll("report");
    await seal(page, id);
    await noScroll("pack");
  });
});
