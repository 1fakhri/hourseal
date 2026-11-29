-- Rate-limiter store for /api/extract and /api/seal (rate-limiter-flexible RateLimiterPostgres).
-- Lives in a private schema that PostgREST does not expose; only the server's direct Postgres
-- connection (SUPABASE_DB_URL) touches it. Keys are HMACs of session ids / IPs, never raw values.
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table if not exists private.rate_limits (
  key varchar(255) primary key,
  points integer not null default 0,
  expire bigint
);

create index if not exists rate_limits_expire_idx on private.rate_limits (expire);

alter table private.rate_limits enable row level security;
revoke all on private.rate_limits from public, anon, authenticated;
