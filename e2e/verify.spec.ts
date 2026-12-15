import { expect, test, type Page } from "@playwright/test";
import { fixtureFiles, hasSealEnv, Sealer, sha256, utcText, type SealedPack } from "./helpers/seal";
import { coveredByBars, v3Audit } from "./helpers/v3";
import { SAMPLE_VERIFY_ID } from "../src/lib/sample";

test.skip(!hasSealEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });

const f = fixtureFiles();
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "text/plain", buffer });
// The drop zone is disabled until the page is hydrated: wait for it, then drop.
const upload = async (page: Page, ...files: Array<ReturnType<typeof file>>) => {
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
};
/** The record's "Timestamp" value once the signature check in the browser is done. */
const stampDone = (page: Page, value: "Confirmed" | "Not confirmed") => expect(page.getByTestId("stamp")).toHaveText(value, { timeout: 20_000 });
const PETROL = "rgb(12, 85, 99)";
const RED = "rgb(209, 41, 26)";
const INK = "rgb(11, 12, 15)";
const color = (page: Page, testId: string) => page.getByTestId(testId).evaluate((el) => getComputedStyle(el).color);

let sealer: Sealer;
let v1: SealedPack;
let v2: SealedPack;
let v3: SealedPack;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  sealer = new Sealer();
  await sealer.start(baseURL!);
  v1 = await sealer.seal(
    [
      { kind: "receipt", mime: "text/plain", bytes: f.receipt },
      { kind: "chat_export", mime: "text/plain", bytes: f.chat },
    ],
    1,
    null,
  );
  v2 = await sealer.seal(
    [
      { kind: "receipt", mime: "text/plain", bytes: f.receipt },
      { kind: "screenshot", mime: "text/plain", bytes: f.later },
    ],
    2,
    v1.packId,
  );
  v3 = await sealer.seal([{ kind: "receipt", mime: "text/plain", bytes: f.receipt }], 3, v2.packId);
  await sealer.tamperTsr(v3.slug);
});
test.afterAll(async () => {
  await sealer?.cleanup();
});

test("before any drop, the page lists what was sealed: neutral name, kind, size, not checked yet", async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const list = page.getByRole("region", { name: "Sealed files" });
  await expect(list).toBeVisible();
  await expect(list.getByText("0 of 2 sealed files checked.", { exact: false })).toBeVisible();
  const items = list.getByRole("row");
  await expect(items).toHaveCount(2);
  for (const [kind, size] of [
    ["Receipt", f.receipt.length],
    ["Chat export", f.chat.length],
  ] as const) {
    const row = items.filter({ hasText: new RegExp(String.raw`^(receipt|chat-export)-\d+\.txt${kind}, `) }); // a neutral label, never the dropped name
    await expect(row, `${kind} row`).toHaveCount(1);
    await expect(row.getByText("Not checked yet")).toBeVisible();
    await expect(row).toContainText(`${kind}, ${size} B`); // both fixtures are under 1 KB
  }
  // no verdict yet; the seal is pressed in ink, its caption says what it is
  await expect(page.getByTestId("verdict")).toHaveCount(0);
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "ink");
  await expect(page.getByText("This pack's seal, drawn from its fingerprint.")).toBeVisible();
});

test('original files show "Unchanged since sealing"', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("my-receipt.txt", f.receipt), file("whatsapp.txt", f.chat));
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByText("Different from the sealed file")).toHaveCount(0);
  await expect(page.getByText("receipt-1.txt").first()).toBeVisible();
  // one petrol verdict at the top: every sealed file matched; the drop zone is now "Check more files"
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-verdict", "unchanged");
  await expect(verdict.getByRole("heading")).toHaveText("Every sealed file matches.");
  await expect(verdict).toContainText("2 checked. 2 unchanged since sealing.");
  expect(await verdict.getByRole("heading").evaluate((el) => getComputedStyle(el).color)).toBe(PETROL);
  await expect(page.getByRole("button", { name: "Check more files" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toHaveCount(0);
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "holds");
  // "It proves" stays ink: petrol is the seal and its verdict only
  expect(await color(page, "proves-heading")).toBe(INK);
  await expect(page.getByTestId("proves-body")).toHaveText(/^The 2 files you checked are, byte for byte, the files sealed at /);
  // every sealed file matched: the "Sealed files" list is gone
  await expect(page.getByRole("region", { name: "Sealed files" })).toHaveCount(0);
});

test('an edited copy shows "Different from the sealed file" with both fingerprints, the changed characters in red', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("edited-receipt.txt", f.edited));
  await expect(page.getByText("Different from the sealed file")).toBeVisible();
  await expect(page.getByText(sha256(f.edited))).toBeVisible();
  await expect(page.getByText(sha256(f.receipt))).toBeVisible();
  await expect(page.getByText("The closest sealed file is receipt-1.txt.")).toBeVisible();
  const bad = page.locator("tr[data-status=different] .hash .bad");
  expect(await bad.count()).toBeGreaterThan(0);
  expect(await bad.first().evaluate((el) => getComputedStyle(el).color)).toBe(RED);
  await expect(page.getByText("Not checked yet").first()).toBeVisible();
  // a red verdict that names the file; "It proves" is never petrol next to a red row
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-verdict", "different");
  await expect(verdict.getByRole("heading")).toHaveText("1 file is different");
  expect(await verdict.getByRole("heading").evaluate((el) => getComputedStyle(el).color)).toBe(RED);
  await expect(verdict).toContainText("edited-receipt.txt is not the file that was sealed");
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "broken");
  expect(await color(page, "proves-heading")).toBe(INK);
  await expect(page.getByText("Every sealed file matches.")).toHaveCount(0);
});

test('one unchanged and one edited file: "1 file is different", then why, the unchanged one on its own row', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await stampDone(page, "Confirmed");
  await upload(page, file("receipt.txt", f.receipt), file("edited.txt", f.edited));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-verdict", "different");
  await expect(verdict.getByRole("heading")).toHaveText("1 file is different");
  // the red heading, then its explanation; the unchanged file is said on its own row, never between them (taste-9 ruling 7)
  await expect(verdict.locator("h2 + p")).toHaveText(/^edited\.txt is not the file that was sealed/);
  await expect(verdict).not.toContainText("unchanged since sealing");
  await expect(page.locator('tr[data-status="unchanged"]')).toContainText("receipt.txt");
  await expect(page.locator('tr[data-status="unchanged"]')).toContainText("Unchanged");
  await expect(page.getByTestId("proves-body")).toHaveText(/^The 1 unchanged file is, byte for byte, the file sealed at .*The different file is not/);
});

test("shows the TSA time and name, \"Timestamp: Confirmed\" in petrol, and what it proves and doesn't", async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await expect(page.getByRole("heading", { name: "Check sealed evidence" })).toBeVisible();
  await stampDone(page, "Confirmed");
  // the Timestamp row's value is petrol (a seal that holds), never green
  expect(await color(page, "stamp")).toBe(PETROL);
  // nothing checked yet: what a match would prove, in ink
  expect(await color(page, "proves-heading")).toBe(INK);
  await expect(page.getByText("The signature was checked in your browser")).toBeVisible();
  // the sealer's local time first, the same moment in UTC under it (UI gate 2, m12)
  await expect(page.getByTestId("tsa-time")).toHaveText(/^\d{1,2} \w{3} \d{4}, \d{1,2}:\d{2} [AP]M \S.* time$/);
  await expect(page.getByTestId("tsa-time-utc")).toContainText(utcText(v1.tsaTime));
  await expect(page.getByTestId("tsa-name")).toHaveText(/^(FreeTSA|DigiCert), an independent timestamp authority$/);
  // the certificate's own name only on request (taste-8 ruling 15)
  await expect(page.getByTestId("tsa-cn")).toBeHidden();
  await page.locator("details.tsa-cert > summary").click();
  await expect(page.getByTestId("tsa-cn")).toHaveText(v1.tsa);
  await expect(page.getByRole("heading", { name: "It proves", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "It doesn't prove", exact: true })).toBeVisible();
  await expect(page.getByText("byte for byte")).toBeVisible();
  await expect(page.getByText(/who wrote it/)).toBeVisible();
  await expect(page.getByText("Your files stay on this device")).toBeVisible();
  // the version closes the explainer's paragraph (taste-8, in-20)
  await expect(page.getByText(/Version 1\.?$/)).toBeVisible();
  // the top bar: the brand, "Sealed evidence check", and "How the seal works" to the landing's seal section
  const bar = page.getByRole("banner");
  await expect(bar.getByText("Sealed evidence check")).toBeVisible();
  await expect(bar.getByRole("link", { name: "How the seal works" })).toHaveAttribute("href", "/#seal");
});

test("old file verifies against its version", async ({ page }) => {
  // the chat export exists only in v1: unchanged on v1, different on v2
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("chat.txt", f.chat));
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toBeVisible();
  await page.goto(`/verify/${v2.slug}`);
  await expect(page.getByText("This replaces an earlier sealed version")).toBeVisible();
  await upload(page, file("chat.txt", f.chat));
  await expect(page.getByText("Different from the sealed file")).toBeVisible();
});

test("unknown slug shows a not-found state", async ({ page }) => {
  await page.goto("/verify/aaaaaaaaaaaaaaaaaaaaaa");
  await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to HourSeal" })).toHaveAttribute("href", "/");
  // the app's own top bar and the plain footer
  await expect(page.getByRole("banner").getByText("Sealed evidence check")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  await v3Audit(page, "not found 1280");
  await page.goto("/verify/x");
  await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
});

test("a record whose timestamp does not verify shows no petrol, no matching rows and no unverified values", async ({ page }) => {
  await page.goto(`/verify/${v3.slug}`);
  await stampDone(page, "Not confirmed");
  expect(await color(page, "stamp")).toBe(RED);
  await upload(page, file("receipt.txt", f.receipt));
  await expect(page.getByText("but the seal itself is not confirmed")).toBeVisible();
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toHaveCount(0);
  // the red alert: the results prove nothing
  await expect(page.getByRole("alert").filter({ hasText: "This pack's seal could not be confirmed" })).toBeVisible();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unconfirmed");
  await expect(page.locator('svg.case-seal[data-mode="holds"]')).toHaveCount(0);
  await expect(page.getByTestId("proves-heading")).toHaveText("What this means");
  await expect(page.getByTestId("proves-body")).toHaveText("This pack's seal could not be confirmed, so this page proves nothing about these files.");
  await expect(page.getByText(/Reason:/)).toHaveCount(0);
  await expect(page.getByText(utcText(v3.tsaTime))).toHaveCount(0);
  await expect(page.getByTestId("tsa-name")).toHaveCount(0);
  expect(await color(page, "proves-heading")).toBe(INK);
  await expect(page.getByTestId("proves-heading").locator("svg")).toHaveCount(0);
  await expect(page.getByText("it did not verify")).toBeVisible();
  await expect(page.getByText("The signature was checked in your browser")).toHaveCount(0);
  // no petrol anywhere on the page but the focus ring: nothing painted #0c5563
  const petrol = await page.evaluate((p) => [...document.querySelectorAll("main *")].filter((el) => getComputedStyle(el).color === p || getComputedStyle(el).backgroundColor === p).length, PETROL);
  expect(petrol).toBe(0);
});

test("a file that cannot be hashed is not reported as different", async ({ page }) => {
  await page.addInitScript(() => {
    const d = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = ((alg: AlgorithmIdentifier, data: BufferSource) =>
      data.byteLength === 7 ? Promise.reject(new Error("boom")) : d(alg, data)) as typeof crypto.subtle.digest;
  });
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("seven.txt", Buffer.from("1234567")));
  await expect(page.getByText("Couldn't read this file. Try again.")).toBeVisible();
  await expect(page.getByText("Different from the sealed file")).toHaveCount(0);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unreadable");
});

test("the drop zone is inert in the server HTML and stray drops never navigate away", async ({ page, request, baseURL }) => {
  const html = await (await request.get(`${baseURL}/verify/${v1.slug}`)).text();
  expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:<svg[\s\S]*?<\/svg>)?[^<]*Loading/);
  await page.goto(`/verify/${v1.slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const prevented = await page.evaluate(() => {
    const out: boolean[] = [];
    for (const type of ["dragover", "drop"]) {
      const ev = new DragEvent(type, { bubbles: true, cancelable: true });
      document.querySelector("h1")!.dispatchEvent(ev);
      out.push(ev.defaultPrevented);
    }
    return out;
  });
  expect(prevented).toEqual([true, true]);
});

/** The animations running on the seal (each half of a broken one runs its own). */
const sealAnimations = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.effect instanceof KeyframeEffect && (a.effect.target as Element | null)?.closest("svg.case-seal"))
      .map((a) => ({ name: (a as CSSAnimation).animationName, ms: Number(a.effect!.getComputedTiming().duration), n: a.effect!.getComputedTiming().iterations })),
  );

test("a different file splits the seal once (400 ms); reduced motion: nothing animates", async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await stampDone(page, "Confirmed");
  await upload(page, file("edited.txt", f.edited));
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "broken");
  const anims = await sealAnimations(page);
  // the split: both halves move apart once, together, over 400 ms; nothing else on the seal (no shake on the row)
  expect(anims.map((a) => a.name).sort()).toEqual(["seal-split-l", "seal-split-r"]);
  for (const a of anims) expect(a).toMatchObject({ ms: 400, n: 1 });
  expect(await page.locator("tr[data-status=different]").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/verify/${v1.slug}`);
  await stampDone(page, "Confirmed");
  await upload(page, file("edited.txt", f.edited));
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "broken");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  // the next batch goes through "Check more files" (the same input)
  await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt), file("chat.txt", f.chat)]);
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "holds");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

// the v3 checks (plan-v3 acceptance step 7) on each state, at desktop and phone width
for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`at ${w}: none, unchanged and different pass the v3 audit and clear the top bar`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/verify/${v1.slug}`);
    await stampDone(page, "Confirmed");
    await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled();
    await v3Audit(page, `none ${w}`);
    expect(await coveredByBars(page), `none ${w}`).toEqual([]);
    // "It proves" and "It doesn't prove": side by side on a desktop, one under the other on a phone
    const [a, b] = await Promise.all(
      ["It proves", "It doesn't prove"].map((name) => page.getByRole("heading", { name, exact: true }).boundingBox()),
    );
    if (w === 1440) {
      expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
      expect(b!.x).toBeGreaterThan(a!.x + a!.width);
    } else {
      expect(b!.y).toBeGreaterThan(a!.y + a!.height);
      expect(Math.abs(a!.x - b!.x)).toBeLessThan(2);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);

    await upload(page, file("receipt.txt", f.receipt), file("chat.txt", f.chat));
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged");
    await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {}))));
    await v3Audit(page, `unchanged ${w}`);
    expect(await coveredByBars(page), `unchanged ${w}`).toEqual([]);

    await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt), file("edited.txt", f.edited)]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different");
    await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {}))));
    await v3Audit(page, `different ${w}`);
    expect(await coveredByBars(page), `different ${w}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  });
}

test("at 768 (tablet): the record well, the drop zone and a different file lay out without sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`/verify/${v1.slug}`);
  await stampDone(page, "Confirmed");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
  await expect(page.getByRole("banner").getByRole("link", { name: "How the seal works" })).toBeVisible();
  await upload(page, file("edited.txt", f.edited));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
  // the fingerprint stays inside its row
  const row = await page.locator("tr[data-status=different]").boundingBox();
  const hash = await page.locator("tr[data-status=different] .hash").first().boundingBox();
  expect(hash!.x + hash!.width).toBeLessThanOrEqual(row!.x + row!.width + 1);
  expect(await coveredByBars(page)).toEqual([]);
});

// Ruling R2: the permanent sample pack, one deliberate production seal of the India sample case (lib/sample). Read only:
// nothing is sealed here. The local server reads the same Supabase project as production, so it serves the real
// record. Its files are not offered for download: a sample case's chat and receipt are made per case (lib/demo/files:
// the chat retimed and re-zipped, the receipt drawn), so no public copy of them is byte-identical to what was sealed.
test("the permanent sample pack opens from its id: the record, a confirmed DigiCert timestamp, its seal and its 2 files", async ({ page }) => {
  await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
  await stampDone(page, "Confirmed");
  await expect(page.getByTestId("pack-title")).toHaveText("UPI payment in India, sealed 15 Dec 2026, 9:19 AM India time");
  await expect(page.getByTestId("tsa-time-utc")).toHaveText("The same moment in UTC is 15 Dec 2026, 03:49:54 UTC");
  await expect(page.getByTestId("tsa-name")).toHaveText("DigiCert, an independent timestamp authority");
  await expect(page.locator("svg.case-seal")).toHaveAttribute("data-mode", "ink");
  await expect(page.getByText("This pack's seal, drawn from its fingerprint.")).toBeVisible();
  const rows = page.getByRole("region", { name: "Sealed files" }).getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: /^receipt-1\.pngReceipt, / })).toHaveCount(1);
  await expect(rows.filter({ hasText: /^chat-export-1\.zipChat export, / })).toHaveCount(1);
  await expect(page.getByText(/Version 1\.$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled();
});
