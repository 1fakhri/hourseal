// Task 11: the judge route /demo on the production build with the real dev Supabase, the real /api/extract and
// the real /api/seal. Run with --workers=1 (extract and seal are rate limited per session).
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { admin, hasSupabaseEnv, localCase, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, localFile, seal, slot, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

// the rail's note on a sample case (v3: "sample case" in the copy, ruling R1)
const ribbon = (page: Page) => page.getByRole("note", { name: "Sample case with sample files. Nothing is filed." });

test("two visitors get different case ids", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await browser.newContext({ timezoneId: "Asia/Kolkata" });
  const b = await browser.newContext({ timezoneId: "Asia/Kolkata" });
  const [pa, pb] = [await a.newPage(), await b.newPage()];
  const idA = await startDemo(pa, "India");
  const idB = await startDemo(pb, "India", { fresh: true }); // no session yet: the real anonymous sign-in path
  expect(idA).not.toBe(idB);
  // each has its own server row (is_demo) and its own device case: nothing one does reaches the other
  const { data } = await admin().from("cases").select("id, owner, is_demo, country").in("id", [idA, idB]);
  expect(data).toHaveLength(2);
  for (const r of data!) expect(r).toMatchObject({ is_demo: true, country: "in" });
  expect(await localCase(pa, idA)).toMatchObject({ isDemo: true, role: "victim", tz: "Asia/Kolkata", country: "in" });
  expect(await localCase(pb, idB)).toMatchObject({ isDemo: true });
  expect(await localCase(pa, idB)).toBeNull(); // another browser's case is not in this one
  // the sample files are already added, and the victim is "This is me"
  await demoFilesReady(pa, 2);
  await expect(pa.getByRole("radio", { name: "Meera Iyer" })).toBeChecked();
  await expect(pa.getByRole("button", { name: /^Day first/ })).toHaveCount(0); // the sample chats are read day first
  await expect(pa.getByRole("button", { name: "Extract the details" })).toBeEnabled();
  // a judge's edit (removing a file) stays in their own case
  await pa.getByRole("button", { name: "Remove in-receipt.png" }).click();
  await expect(pa.getByRole("list", { name: "Your files" }).getByRole("listitem")).toHaveCount(1);
  await demoFilesReady(pb, 2);
  await a.close();
  await b.close();
});

test("on days 1 to 12 the sample case never asks which way the dates are written; a real upload still does", async ({ page }) => {
  test.setTimeout(120_000);
  // a fixed clock on the 3rd: the staged chat is dated "today", so 03/12 could be either order
  await page.clock.setFixedTime(new Date("2026-12-03T15:30:00+05:30"));
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const chat = (await slot(page, id, "chat")) as { dateOrder: string; ambiguous: boolean; orderChosen: boolean; messages: Array<{ at: string }> };
  expect(chat.messages[0].at.startsWith("2026-12-03")).toBe(true); // the chat really is dated on an ambiguous day
  expect(chat).toMatchObject({ dateOrder: "dmy", ambiguous: false });
  await expect(page.getByRole("heading", { name: "Which way are the dates written?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Extract the details" })).toBeEnabled();
  // a chat the person adds themselves keeps the question, in a sample case too
  await page.getByRole("button", { name: "Remove in-chat.zip" }).click();
  const own = ["05/11/2026, 21:38 - Asha Rao: Sir, is this the bank?", "05/11/2026, 21:40 - Vikram Das: Yes madam, send ₹2,000 to verify"].join("\n");
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles({ name: "WhatsApp Chat with Vikram Das.txt", mimeType: "text/plain", buffer: Buffer.from(own) });
  await expect(page.getByRole("heading", { name: "Which way are the dates written?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Extract the details" })).toBeDisabled();
});

test("when the sample files can't be made, the screen says so and Try again adds them", async ({ page }) => {
  test.setTimeout(120_000);
  let broken = true;
  await page.route("**/demo/in-chat.zip", (r) => (broken ? r.abort() : r.continue()));
  await startDemo(page, "India");
  const alert = page.getByRole("alert").filter({ hasText: "We couldn't get the sample files ready." });
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "Your files" })).toHaveCount(0);
  await expect(page.getByText("Adding the sample chat and receipts to this case…")).toHaveCount(0);
  broken = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await demoFilesReady(page, 2, { retry: false });
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Meera Iyer" })).toBeChecked();
});

test("on a demo arrival the receipt reader downloads only after the sample files are listed (R6 review I3)", async ({ page }) => {
  test.setTimeout(120_000);
  // in the page's own clock: when the files list first shows a file, and when each reader download starts
  await page.addInitScript(() => {
    const w = window as unknown as { __listedAt?: number; __ocrAt: number[] };
    w.__ocrAt = [];
    new PerformanceObserver((l) => {
      for (const en of l.getEntries()) if (/\/(tesseract|tessdata)\//.test(en.name)) w.__ocrAt.push(en.startTime);
    }).observe({ type: "resource", buffered: true });
    const mo = new MutationObserver(() => {
      const h = document.getElementById("files-title");
      if (w.__listedAt === undefined && h?.closest("section")?.querySelector("li")) {
        w.__listedAt = performance.now();
        mo.disconnect();
      }
    });
    mo.observe(document, { childList: true, subtree: true });
  });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const { listedAt, ocrAt } = await page.evaluate(() => {
    const w = window as unknown as { __listedAt?: number; __ocrAt: number[] };
    return { listedAt: w.__listedAt, ocrAt: w.__ocrAt };
  });
  expect(listedAt, "the files list showed").toBeGreaterThan(0);
  expect(ocrAt.length, "the receipt was read on the device").toBeGreaterThan(0);
  // nothing competes with the sample files and their receipt font while they are made (fix-demo-flake's root cause)
  expect(Math.min(...ocrAt), "the first reader download starts after the files are listed").toBeGreaterThanOrEqual(listedAt!);
  // every sample is in: "Use the sample files" has nothing left to add; removing one brings it back, and it adds only
  // that one (R6 review m7)
  await expect(page.getByRole("button", { name: "Use the sample files" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove in-receipt.png" }).click();
  await page.getByRole("button", { name: "Use the sample files" }).click();
  await demoFilesReady(page, 2);
  await expect(page.getByRole("alert").filter({ hasText: /already in your files/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use the sample files" })).toHaveCount(0);
});

test("demo runs the real extraction", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "India");
  await expect(ribbon(page)).toBeVisible();
  await demoFilesReady(page, 2);
  await expect(page.getByRole("radio", { name: "Meera Iyer" })).toBeChecked();
  // the sample files are dated from this case: the receipt's time is the case's payment time, about 12 minutes ago
  const local = (await localCase(page, id))!;
  const paidAgo = (Date.now() - Date.parse(local.scamAt as string)) / 60_000;
  expect(paidAgo).toBeGreaterThan(11);
  expect(paidAgo).toBeLessThan(20);
  const receipts = (await slot(page, id, "receipts")) as Array<{ fields: { time: { value: string } | null; amount: { value: string; lookalike?: true } | null; currency: { value: string; lookalike?: true } | null } }>;
  expect(Math.abs(Date.parse(receipts[0].fields.time!.value) - Date.parse(local.scamAt as string))).toBeLessThan(60_000);
  expect(receipts[0].fields.amount!.value).toBe("49999.00"); // the planted mismatch: the chat says 50,000
  // read for certain (the receipt's "INR 49,999.00" row), not from the headline ₹ that OCR sees as ¥ ("check this")
  expect(receipts[0].fields.amount!.lookalike).toBeUndefined();
  expect(receipts[0].fields.currency).toMatchObject({ value: "INR" });
  expect(receipts[0].fields.currency!.lookalike).toBeUndefined();
  await extract(page, id);
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[] } };
  expect(x.result.provider).not.toBe("none");
  expect(x.result.payments.length).toBeGreaterThan(0);
  await expect(ribbon(page)).toBeVisible();
  await confirmAll(page, id);
  await expect(ribbon(page)).toBeVisible();
  const pack = await seal(page, id);
  await expect(ribbon(page)).toBeVisible();
  const receipt = await localFile(page, id, "in-receipt.png"); // the receipt made for this case, as sealed
  await page.goto(`/verify/${pack.public_slug}`);
  await expect(page.getByRole("heading", { level: 1, name: "Check sealed evidence" })).toBeVisible();
  await expect(ribbon(page)).toHaveCount(0); // the public verify page never says "demo"
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(receipt);
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toBeVisible({ timeout: 20_000 });
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  ownSession();
  test("demo ribbon visible on every step", async ({ page }) => {
    test.setTimeout(300_000);
    const id = await startDemo(page, "Indonesia");
    await expect(ribbon(page)).toBeVisible(); // evidence
    await demoFilesReady(page, 3);
    await expect(page.getByRole("radio", { name: "Dewi Lestari" })).toBeChecked();
    const local = (await localCase(page, id))!;
    expect(local.tz).toBe("Asia/Jakarta");
    const receipts = (await slot(page, id, "receipts")) as Array<{ fields: { time: { value: string } | null } }>;
    const times = receipts.map((r) => Date.parse(r.fields.time!.value)).sort((a, b) => a - b);
    expect(Math.abs(times[0] - Date.parse(local.scamAt as string))).toBeLessThan(60_000); // first transfer = the case's payment
    expect(times[1]).toBeLessThan(Date.now());
    await extract(page, id);
    await expect(ribbon(page)).toBeVisible(); // review
    await confirmAll(page, id);
    await expect(ribbon(page)).toBeVisible(); // report
    await seal(page, id);
    await expect(ribbon(page)).toBeVisible(); // pack
    await page.goto(`/case/${id}`);
    await expect(ribbon(page)).toBeVisible(); // case home
  });
});

test("clients cannot insert into cases at all (M1); is_demo stays server-side", async ({ baseURL }) => {
  test.setTimeout(60_000);
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data: s, error: se } = await anon.auth.signInAnonymously();
  expect(se).toBeNull();
  const owner = s.session!.user.id;
  try {
    // an anonymous session has no INSERT privilege on cases: plain, demo-flagged and bulk inserts all fail
    for (const row of [{ country: "in" }, { country: "in", is_demo: true }, [{ country: "in" }, { country: "id" }]]) {
      const refused = await anon.from("cases").insert(row).select("id");
      expect(refused.error).not.toBeNull();
      expect(refused.data).toBeNull();
      expect([401, 403]).toContain(refused.status);
    }
    // the routes answer 401 without a session
    for (const path of ["/api/demo-case", "/api/case"]) {
      const bare = await fetch(`${baseURL}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ country: "in" }) });
      expect(bare.status).toBe(401);
    }
    const { data: rows } = await admin().from("cases").select("id").eq("owner", owner);
    expect(rows).toEqual([]);
  } finally {
    await admin().from("cases").delete().eq("owner", owner);
    await admin().auth.admin.deleteUser(owner);
  }
});
