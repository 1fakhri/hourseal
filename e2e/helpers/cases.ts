// Test-only: opens real cases through the /start UI (real anonymous Supabase session + cases row) and removes
// the rows and the anonymous users afterwards with the service role. Never imported by app code.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { SESSION_FILE, type SharedSession } from "../global-setup";

const envFile = resolve(__dirname, "../../.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const hasSupabaseEnv = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

export const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

const opened = new Set<string>();

/** Tracks a case a test opened some other way (the demo route), so the cleanup removes it. */
export const trackCase = (id: string) => void opened.add(id);

export const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/**
 * Supabase allows 30 anonymous sign-ups per hour per IP. All tests share the one anonymous session made in
 * e2e/global-setup.ts: its auth cookies are added before /start, so the app finds a session and skips
 * signInAnonymously. Local cases stay per test (IndexedDB is per browser context).
 */
const shared: SharedSession | null = existsSync(SESSION_FILE)
  ? (JSON.parse(readFileSync(SESSION_FILE, "utf8")) as SharedSession)
  : null;

/**
 * The session a describe opened for itself (see ownSession), innermost first. A full run opens more cases than one
 * session may in an hour (F2: 10 per session), so each describe that opens cases signs in once on its own.
 */
const own: SharedSession[] = [];

/** @supabase/ssr cookie format: "base64-" + base64url(JSON session), chunked at 3180 characters. */
export function sessionCookies(session: object): Array<{ name: string; value: string }> {
  const key = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0]}-auth-token`;
  const value = "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url");
  const chunks = value.match(/.{1,3180}/g)!;
  return chunks.length === 1 ? [{ name: key, value }] : chunks.map((c, i) => ({ name: `${key}.${i}`, value: c }));
}

/**
 * Gives the enclosing describe (or file) its own anonymous session: signed in once before its tests, used by
 * shareSession, and removed with its cases and packs afterwards. Falls back to the shared session when the
 * sign-in is refused (Supabase limits anonymous sign-ups per IP).
 */
export function ownSession() {
  let mine: SharedSession | null = null;
  test.beforeAll(async () => {
    if (!hasSupabaseEnv) return;
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInAnonymously();
    if (error || !data.session) {
      console.warn(`own anonymous session not created (${error?.message}); using the shared one`);
      return;
    }
    mine = { userId: data.session.user.id, cookies: sessionCookies(data.session) };
    own.unshift(mine);
  });
  test.afterAll(async () => {
    if (!mine) return;
    const m = mine;
    own.splice(own.indexOf(m), 1);
    mine = null;
    const a = admin();
    const { data } = await a.from("cases").select("id").eq("owner", m.userId);
    const ids = (data ?? []).map((r) => r.id as string);
    if (ids.length) await a.from("packs").delete().in("case_id", ids);
    await a.from("cases").delete().eq("owner", m.userId);
    await a.auth.admin.deleteUser(m.userId);
  });
}

/** Call before the first /start visit in a test. `fresh` keeps the real "no session yet" sign-in path. */
export async function shareSession(page: Page, fresh = false) {
  const s = own[0] ?? shared;
  if (!s || fresh) return;
  // cookies are per host, not per port: this covers both local servers (:3000 and :3001)
  await page.context().addCookies(s.cookies.map((c) => ({ ...c, domain: "localhost", path: "/" })));
}

/** Waits for /case/[id] after "Open my case" (fails fast with the page's own error), tracks it for cleanup. */
export async function awaitOpenedCase(page: Page): Promise<string> {
  const failure = page.getByRole("alert").filter({ hasText: /couldn't|offline|browser/ });
  await Promise.race([
    page.waitForURL(/\/case\/[0-9a-f-]{36}$/, { timeout: 30_000 }),
    failure.waitFor({ timeout: 30_000 }).then(async () => {
      throw new Error(`opening the case failed: ${await failure.textContent()}`);
    }),
  ]);
  const id = page.url().match(UUID_RE)![0];
  opened.add(id);
  return id;
}

/** Fills /start and opens a case. Returns the case id from the URL. */
export async function openCase(
  page: Page,
  country: "India" | "Indonesia" = "India",
  role: "I'm the victim" | "I'm helping someone" = "I'm the victim",
  { fresh = false }: { fresh?: boolean } = {},
): Promise<string> {
  await shareSession(page, fresh);
  await page.goto("/start");
  const submit = page.getByRole("button", { name: "Open my case" });
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  // the radios are visually hidden inside their tiles: pick the tile, then check the radio state
  await page.locator("label").filter({ has: page.getByText(country, { exact: true }) }).click();
  await expect(page.getByRole("radio", { name: country, exact: true })).toBeChecked();
  await page.locator("label").filter({ has: page.getByText(role, { exact: true }) }).click();
  await expect(page.getByRole("radio", { name: role, exact: true })).toBeChecked();
  await submit.click();
  return awaitOpenedCase(page);
}

/** The LocalCase as stored in IndexedDB on this page's origin. */
export async function localCase(page: Page, id: string): Promise<Record<string, unknown> | null> {
  return page.evaluate(
    (caseId) =>
      new Promise<Record<string, unknown> | null>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("cases")) return res(null);
          const get = db.transaction("cases").objectStore("cases").get(caseId);
          get.onsuccess = () => res((get.result as Record<string, unknown>) ?? null);
          get.onerror = () => rej(get.error);
        };
      }),
    id,
  );
}

/** Deletes every case row opened in this worker and its anonymous owner. */
export async function cleanupCases() {
  if (!opened.size) return;
  const a = admin();
  const { data } = await a.from("cases").select("id, owner").in("id", [...opened]);
  for (const row of data ?? []) await a.from("cases").delete().eq("id", row.id);
  // the shared session's user is removed once, in the global teardown; a describe's own one by ownSession
  for (const owner of new Set((data ?? []).map((r) => r.owner as string)))
    if (owner !== shared?.userId && !own.some((o) => o.userId === owner)) await a.auth.admin.deleteUser(owner);
  opened.clear();
}

/**
 * Two sample cases written straight into this page's IndexedDB (no server row, no seal): the India sample case,
 * sealed, with its receipt read (₹49,999 to secure.helpdesk.mh@okaxis), and the Indonesia sample case with its report
 * ready (Rp 2.500.000 to the BRI account ending 4105). Run on a page of the app's origin; reload to list them.
 */
export const SEEDED = {
  in: "a0000000-0000-4000-8000-000000000001",
  id: "a0000000-0000-4000-8000-000000000002",
} as const;
export async function seedCases(page: Page) {
  await page.evaluate(
    (ids) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open("goldenhour", 1);
        // the app's own schema (src/lib/store/db.ts), when this origin has none yet
        req.onupgradeneeded = () => {
          const d = req.result;
          d.createObjectStore("cases", { keyPath: "id" });
          d.createObjectStore("files", { keyPath: "id" }).createIndex("caseId", "caseId");
          d.createObjectStore("slots", { keyPath: ["caseId", "key"] });
        };
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction(["cases", "slots"], "readwrite");
          const cases = tx.objectStore("cases");
          const slots = tx.objectStore("slots");
          cases.put({ id: ids.in, country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-11-20T16:46:00.000Z", scamAt: "2026-11-20T16:34:00.000Z", scamAtSource: "demo", isDemo: true, status: "sealed" });
          cases.put({ id: ids.id, country: "id", role: "victim", tz: "Asia/Jakarta", openedAt: "2026-11-20T14:53:00.000Z", scamAt: "2026-11-20T14:41:00.000Z", scamAtSource: "demo", isDemo: true, status: "report" });
          const receipt = (amount: string, payee: string) => ({ fileId: "r1", fields: { amount: { value: amount }, payee: { value: payee } } });
          slots.put({ caseId: ids.in, key: "receipts", isMap: false, value: [receipt("49999.00", "secure.helpdesk.mh@okaxis")] });
          slots.put({ caseId: ids.id, key: "receipts", isMap: false, value: [receipt("2500000", "7712 0100 9834 105")] });
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    SEEDED,
  );
}
