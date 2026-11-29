# GoldenHour

Calm, step-by-step help in the first hour after a scam: gather evidence, file the report, seal an evidence pack that anyone can verify. Next.js 16 (App Router, `cacheComponents`), Tailwind 4, Supabase.

Live: https://goldenhour-help.vercel.app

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

Tests and checks:

```bash
npm test               # vitest (unit + component)
npm run test:e2e       # playwright (builds and starts the app)
npm run typecheck      # next typegen && tsc --noEmit
npm run lint
npm run build
```

Design tokens live in `src/app/globals.css`; UI primitives in `src/ui/`.
