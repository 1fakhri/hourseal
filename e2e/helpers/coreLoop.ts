// Test-only: the core-loop walk (landing -> start -> evidence -> review -> report -> pack) shared by the e2e
// tests and the screenshot spec. Never imported by app code.
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import { assertNoRawIdentifiers } from "../../src/lib/privacy/detect";
import { admin, awaitOpenedCase, cleanupCases, shareSession, trackCase, UUID_RE } from "./cases";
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
  await page.getByRole("link", { name: "I just got scammed" }).click();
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
  await expect(list.getByText(/Reading/)).toHaveCount(0, { timeout: OCR_WAIT_MS });
  await page.getByRole("radio", { name: me }).check();
}

/** The "What the AI sees" panel after the token morph: labels, never a raw identifier. */
export async function checkAiSees(page: Page, raw: string[], token = "[UPI-1]") {
  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded(); // the morph starts when the panel comes into view
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  await expect(panel.getByText(token, { exact: true }).first()).toBeVisible();
  const text = (await panel.textContent()) ?? "";
  expect(text).not.toMatch(/\d{9,}/);
  for (const r of raw) expect(text).not.toContain(r);
  const chat = (await panel.getByTestId("ai-chat").textContent()) ?? "";
  expect(() => assertNoRawIdentifiers(chat)).not.toThrow();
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

export async function extract(page: Page, id: string) {
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible({ timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  console.log(`extraction: provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`);
}

/** Confirms every number, reads the story and chronology, keeps every suspect the AI was unsure of, then makes the report. */
export async function confirmAll(page: Page, id: string) {
  const primary = page.getByRole("button", { name: "Everything's right: make my report" });
  await expect(primary).toBeDisabled();
  for (let i = 0; i < 40 && !(await primary.isEnabled()); i++) {
    const keep = page.getByRole("button", { name: "Yes, it's the scammer's" });
    if (await keep.count()) await keep.first().click();
    // numbers: "matches the screenshot"; the AI's story and chronology: "I've read it"
    else await page.getByRole("button", { name: /(?:matches the screenshot|I've read it)$/ }).first().click();
  }
  await expect(primary).toBeEnabled();
  await primary.click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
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
  const button = page.getByRole("button", { name: new RegExp(`^${tile}: `) });
  await expect(button).toBeEnabled({ timeout: 20_000 });
  await button.click();
  await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 30_000 });
  const id = page.url().match(UUID_RE)![0];
  trackCase(id);
  opened.push(id);
  return id;
}

/** The sample files appear on their own and are read on the device; the judge presses "Extract the details". */
export async function demoFilesReady(page: Page, count: number) {
  const list = page.getByRole("list", { name: "Your files" });
  await expect(list.getByRole("listitem")).toHaveCount(count, { timeout: 30_000 });
  await expect(list.getByText(/Reading/)).toHaveCount(0, { timeout: OCR_WAIT_MS });
}
