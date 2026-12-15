# Developing HourSeal

Setup is in the [README](README.md#run-it). This file covers tests, checks and deployment.

## Checks

```bash
npm test             # vitest: unit + component tests (jsdom, fake-indexeddb)
npm run lint         # eslint
npm run typecheck    # next typegen && tsc --noEmit
npm run build        # next build (prebuild copies the OCR assets into public/)
```

`npm install` and `npm run build` run `scripts/copy-tessdata.mjs`, which copies the tesseract.js worker, core and language data into `public/` so OCR loads from our own origin. The output is gitignored.

Live Gemini test (off by default, spends free-tier quota): `LIVE_GEMINI=1 npx vitest run src/lib/ai/live-extract.test.ts`; add `LIVE_GEMINI_EACH=1` to call each model in `GEMINI_MODELS` on its own. It reads `GEMINI_API_KEY` and `GEMINI_MODELS` from `.env.local` and prints only the model names and outcomes.

## End-to-end tests (Playwright)

```bash
npx playwright install chromium   # once
npm run test:e2e
```

- Two projects. `chromium` runs against a production build (`npm run build && npm run start`, port 3000). `chromium-dev` runs the `*.dev.spec.ts` specs (OCR and image-compression harness pages under `/dev/*`, which the production build does not serve) against `next dev -p 3001`. Outside CI a server already running on either port is reused.
- **Env:** specs that open cases need `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL` in `.env.local`; without them they skip. The servers themselves need the full `.env.local` (including `GEMINI_API_KEY`).
- **Shared session:** `e2e/global-setup.ts` signs in anonymously once per run and shares the session with every worker (anonymous sign-ups are rate limited per IP). It also deletes the two limiter rows for `127.0.0.1` (the case and pre-auth buckets), so a local run isn't refused for opening too many cases. `e2e/global-teardown.ts` deletes that user and its cases.
- **Mind the database:** the local server uses whatever Supabase project `.env.local` points at, including its rate-limit table. Point it at a separate project if you don't want test cases in production.
- `E2E_OCR_WAIT_MS` raises the OCR wait (default 90 s) on a slow machine.
- `e2e/prod-smoke.spec.ts` checks that the production build does not serve the `/dev/*` harness pages.

### Screenshot specs

These only run when asked, one worker each:

- `e2e/v3-shots.spec.ts`: the per-screen captures of the v3 redesign, at 1440 and 390, against a server you started (`playwright.local.config.ts`; `V3_BASE_URL` points it at another port, default `http://localhost:3000`). `V3SHOTS=1 V3_TASK=<task> npx playwright test -c playwright.local.config.ts e2e/v3-shots.spec.ts --workers=1` writes `../pitch/screenshots/v3-check/<task>/`; `V3_TASK=t9-final` shots every screen once, with one local seal. `node scripts/v3-compare.mjs <task>` then sets each capture beside its mockup.
- `e2e/landing-crops.spec.ts`: the landing page's pictures (`public/landing/*.png`, at 2x). `CROPS=app` takes them from the real app (the India sample case, one local seal, and the Indonesia report) against `V3_BASE_URL`; `CROPS=mock` takes them from the mockups. `CROPS_ONLY=a,b` redoes only those crops. The crops are listed in `e2e/helpers/landingCrops.ts`.
- `e2e/verify-screenshots.spec.ts` (`SHOTS=1`): the verify page's states at 1440 and 390 with axe, written to `../pitch/screenshots/dev/`; it seals its own fixture pack.
- `e2e/final-screenshots.spec.ts`: the pitch frames, both sample cases walked end to end at 1440 and 390 (2x), from **production** (`https://hourseal.vercel.app`; `FINAL_BASE` points it elsewhere, `FINAL_OUT` moves the output from `../pitch/screenshots/final/`). `FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts --workers=1`; `pw.final.config.ts` has no `webServer` and no global setup, so no local server starts. `-g India` or `-g Indonesia` runs one country. Each frame is nudged so no line or button is cut by the sticky top bar or the action bar, and soft checks flag a cut, HourSeal's own UI in green, or a case page without its "Sample case" label.

**Rate limits to mind:** each country run of the final spec spends one Gemini extraction (the free tier allows about 20 requests a day per model) and one seal. Sealing is limited to 10 per session and 30 per hour per IP; extraction to 20 per session and 60 per hour per IP; opening cases to 10 per session and 30 per hour per IP (`src/server/limits.ts`). Every costly route also shares a pre-auth budget of 300 per hour per IP.

## Supabase

- Migrations: `supabase/migrations/*.sql`, applied with `node scripts/apply-migration.mjs` (reads `SUPABASE_DB_URL` from `.env.local`). `node scripts/apply-migration.mjs 0008` applies only the files starting with that prefix; re-running every file would briefly undo later revocations.
- Checks against the database (read-only, rolled back): `node scripts/check-function-privileges.mjs` and `node scripts/check-purge.mjs`.
- Project settings that are not in the migrations (anonymous sign-ins, their rate limit, email provider off, redirect list, CAPTCHA): [docs/supabase-settings.md](docs/supabase-settings.md).

## Deployment

- Vercel, production deploys from `main`. Set the same variables as `.env.example` in the Vercel project; `CRON_SECRET` (at least 32 random characters) is required in production, and the server refuses to start without it.
- `vercel.json` schedules `/api/cron/purge-demo` daily at 03:17 UTC: it removes demo cases and anonymous users with no case after 7 days. One exception: the sample case behind the landing's and `/demo`'s verify link (`SAMPLE_CASE_ID` in `src/server/sampleCase.ts`, listed in `KEPT_DEMO_CASES`) is never purged, so its public verify page and the files in `public/sample/` keep working through judging. After judging, revert it with `KEPT_DEMO_CASES = []`; the next purge then removes it like any demo case.
- `GEMINI_MODELS` is the provider order, tried first to last with hedging (a second model starts after 6 s without an answer; each call times out at 12 s; no new model starts after 20 s, then the rules fallback). The default is `gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.5-flash,gemini-3.6-flash`: the fastest model sits second, as the hedge partner. `GROQ_API_KEY`, when set, adds Groq after the Gemini models.
- `TSA_PRIMARY` defaults to DigiCert and `TSA_FALLBACK` to FreeTSA (FreeTSA has been refusing requests, so DigiCert goes first).
