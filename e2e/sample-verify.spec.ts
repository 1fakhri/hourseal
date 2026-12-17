// Ruling R2 and Task 9a (carried item 1): the permanent sample pack, one deliberate production seal of the India sample
// case (lib/sample), checked READ ONLY: nothing is sealed or written here. Its page offers the exact sealed files
// (public/sample, the bytes the seal covers), and dropping them shows the seal hold. By default against production
// after the deploy (SAMPLE_BASE_URL, default https://hourseal.vercel.app); SAMPLE_BASE_URL=http://localhost:3100 checks
// a local server, which reads the same Supabase project.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { SAMPLE_FILES, SAMPLE_VERIFY_ID } from "../src/lib/sample";

test.use({ baseURL: process.env.SAMPLE_BASE_URL ?? "https://hourseal.vercel.app", timezoneId: "Asia/Kolkata", acceptDownloads: true });

const PETROL = "rgb(12, 85, 99)";

test("the sample pack opens from its id: the record, a confirmed DigiCert timestamp, its seal and its 2 files", async ({ page }) => {
  await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
  await expect(page.getByTestId("pack-title")).toHaveText("UPI payment in India, sealed 15 Dec 2026, 9:19 AM India time");
  await expect(page.getByTestId("tsa-time-utc")).toHaveText("The same moment in UTC is 15 Dec 2026, 03:49:54 UTC");
  await expect(page.getByTestId("tsa-name")).toHaveText("DigiCert, an independent timestamp authority.");
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "ink");
  await expect(page.getByText("This pack's seal, drawn from its fingerprint.")).toBeVisible();
  const rows = page.getByRole("region", { name: "Sealed files" }).getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: /^receipt-1\.pngReceipt, / })).toHaveCount(1);
  await expect(rows.filter({ hasText: /^chat-export-1\.zipChat export, / })).toHaveCount(1);
  await expect(page.getByText(/Version 1\.$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled();
});

test("its two files download, and dropped back they match: every sealed file matches, the seal holds in petrol", async ({ page }) => {
  await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
  const note = page.getByRole("note", { name: "The sample case's files" });
  await expect(note).toContainText("This is the sample case's pack. Download its two files and drop them below to watch the seal hold.");
  const dropped = [];
  for (const f of SAMPLE_FILES) {
    const link = note.getByRole("link", { name: `Download ${f.name}` });
    await expect(link).toHaveAttribute("href", f.href);
    await expect(link).toHaveAttribute("download", f.name);
    const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect(dl.suggestedFilename()).toBe(f.name);
    const buffer = readFileSync((await dl.path())!);
    expect(buffer.length).toBe(f.size);
    dropped.push({ name: f.name, mimeType: f.name.endsWith(".zip") ? "application/zip" : "image/png", buffer });
  }
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(dropped);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  await expect(verdict.getByRole("heading", { level: 2 })).toHaveText("Every sealed file matches.");
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "holds");
  await expect(page.locator("svg.case-seal .seal-edge").first()).toHaveCSS("fill", PETROL);
});

test("only the sample pack offers files: an unknown pack's page has no such note", async ({ page }) => {
  await page.goto("/verify/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("note", { name: "The sample case's files" })).toHaveCount(0);
});
