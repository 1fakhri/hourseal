# Supabase project settings the app depends on

These live in the Supabase project, not in this repo, so a fresh project does not get them from `supabase/migrations`. Set them in Dashboard > Authentication, or with the Management API (`PATCH /v1/projects/{ref}/config/auth`). Values below were read from the live project on 2026-11-30; the email provider and redirect list rows were changed through the Management API and read back on 2026-12-10.

## Authentication

| Setting (API field) | Value | Why the app needs it |
|---|---|---|
| Anonymous sign-ins (`external_anonymous_users_enabled`) | **on** | Every visitor gets an anonymous session: `/start`, `/demo`. No account, no email. Without it nothing can open a case. |
| Rate limit for anonymous sign-ins (`rate_limit_anonymous_users`) | **300 per hour per IP** | The Supabase default is 30. The default is too low for a shared network (a hackathon room, one carrier NAT). The core flow signs in once per visitor. Lowering it blocks real users; raising it widens the account-creation abuse surface (each sign-in creates an `auth.users` row). |
| Token refresh rate limit (`rate_limit_token_refresh`) | 150 per 5 min per IP | The browser client refreshes the 1 hour access token (`postApi` retries once after a 401). |
| Access token lifetime (`jwt_exp`) | 3600 s | The server checks the session with `auth.getUser()` on every request, so a shorter or longer lifetime changes nothing for security; 1 hour keeps refreshes rare. |
| Refresh token rotation (`refresh_token_rotation_enabled`) | on, reuse interval 10 s | Default. Protects a stolen refresh token. |
| Allow new users to sign up (`disable_signup`) | false | Anonymous sign-in counts as a sign-up. |
| Email provider (`external_email_enabled`) | **off** (since 2026-12-10) | The app has no email login (only `signInAnonymously`). Off, no magic link or password reset can be sent for this project at all (security review gate 2, L-N7). |
| Confirm email (`mailer_autoconfirm`) | false (unused) | The app has no email login. |
| Site URL (`site_url`) | `https://hourseal.vercel.app` | Only used by Supabase's own redirects; the app has no auth callbacks. |
| Redirect allow list (`uri_allow_list`) | `https://hourseal.vercel.app/**`, `http://localhost:3000/**` | Same. The old `goldenhour-help.vercel.app/**` entry was removed on 2026-12-10 (gate 2, L-N7): a released domain left on the list could receive auth tokens. |
| CAPTCHA (`security_captcha_enabled`) | **off** (known limit) | Turnstile or hCaptcha would stop scripted anonymous sign-ups but adds friction at the worst moment for a scam victim. The abuse that matters is capped elsewhere: `/api/case` (10 per session, 30 per IP per hour), a trigger of at most 50 cases per owner, and per-IP limits on the AI routes. |

Privacy note: Supabase's auth audit log records the IP of each anonymous sign-in. The "no account" claim covers what the app stores, not the platform's own logs.

## Database access (migrations, not dashboard settings)

- `public.cases`: clients (`anon`, `authenticated`) cannot insert, update or delete. `authenticated` has `SELECT` through the owner-only RLS policy. Cases are created by `POST /api/case` (service role). Migration `0005`.
- `public.packs`: `authenticated` has `SELECT` (owner-only RLS); writes only by the server.
- `public.public_packs` view: no client privileges. Anonymous verify calls `get_public_pack(slug)`.
- `private.rate_limits`: server-only (direct Postgres connection through `SUPABASE_DB_URL`).
- `public.purge_stale_anonymous_users(days, limit)`: executable by `service_role` only (the daily purge cron). Deletes anonymous users older than 7 days who own no case, in one statement (`not exists`, rows locked `for update skip locked`). `cases.owner` now references `auth.users` (`not valid`: new rows only), so a case insert racing the purge fails instead of leaving a case with no owner. Migration `0008`; checked by `scripts/check-purge.mjs` (rolled back).
- Default privileges for new objects created by `postgres` in `public` no longer grant to `anon` or `authenticated`.

## Environment

The service role key and DB URL are server-only and are checked at boot (`src/server/env.ts`), as is `CRON_SECRET` in production (at least 32 random characters; Vercel Cron sends it as a bearer token).
