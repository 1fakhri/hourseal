# HourSeal

Calm, step-by-step help in the first hour after a scam: gather evidence, file the report, seal an evidence pack that anyone can verify. Next.js 16 (App Router, `cacheComponents`), Tailwind 4, Supabase.

Live: https://hourseal.vercel.app

## Setup

Prerequisites: Node 22+, npm, a Supabase project (Postgres), a Gemini API key.

```bash
cp .env.example .env.local        # then fill in real values (never commit .env.local)
npm install
node scripts/apply-migration.mjs  # applies supabase/migrations/*.sql using SUPABASE_DB_URL
npm run dev                       # http://localhost:3000
```

The server refuses to start with a missing, empty or placeholder value (see `src/server/env.ts`).
`GROQ_API_KEY` is optional (the provider is skipped when unset).

In production the server also needs `CRON_SECRET` (at least 32 random characters, for the daily demo purge) and refuses to start without it. A placeholder is refused too: a value that contains its `.env.example` text (or the URL parts `your-project-ref`, `your-db-password`, `aws-0-region`), starts with `your-` or `changeme`, or is exactly `xxx` (or more x's), `changeme`, `example`, `placeholder` or `test`. A real key that merely contains `test` or `xxx` is accepted.

**Supabase project settings** (not in the migrations): turn on anonymous sign-ins and set the anonymous sign-in rate limit to 300 per hour per IP (the default of 30 is too low for a shared network). Full list and reasons: [docs/supabase-settings.md](docs/supabase-settings.md). Migration `0005` removes client inserts on `cases`: cases are created by `POST /api/case`.

Tests and checks:

```bash
npm test               # vitest (unit + component)
npm run test:e2e       # playwright (builds and starts the app)
npm run typecheck      # next typegen && tsc --noEmit
npm run lint
npm run build
```

Design tokens live in `src/app/globals.css`; UI primitives in `src/ui/`.
