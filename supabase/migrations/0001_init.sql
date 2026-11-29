-- GoldenHour initial schema: cases + sealed packs, owner-only RLS, public verify access.

create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  country text check (country in ('in', 'id')),
  is_demo boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.packs (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references public.cases (id),
  version int,
  prev_pack_id uuid null references public.packs (id),
  manifest jsonb,
  manifest_sha256 text,
  tsr text,
  tsa text,
  tsa_time timestamptz,
  public_slug text unique,
  created_at timestamptz default now()
);

create index if not exists packs_case_id_idx on public.packs (case_id);

alter table public.cases enable row level security;
alter table public.packs enable row level security;

-- Owner-only select/insert (no update/delete policies: packs are append-only).
drop policy if exists cases_owner_select on public.cases;
create policy cases_owner_select on public.cases
  for select to authenticated using (owner = (select auth.uid()));

drop policy if exists cases_owner_insert on public.cases;
create policy cases_owner_insert on public.cases
  for insert to authenticated with check (owner = (select auth.uid()));

drop policy if exists packs_owner_select on public.packs;
create policy packs_owner_select on public.packs
  for select to authenticated using (
    exists (select 1 from public.cases c where c.id = packs.case_id and c.owner = (select auth.uid()))
  );

drop policy if exists packs_owner_insert on public.packs;
create policy packs_owner_insert on public.packs
  for insert to authenticated with check (
    exists (select 1 from public.cases c where c.id = packs.case_id and c.owner = (select auth.uid()))
  );

revoke all on public.cases from anon;
revoke all on public.packs from anon;

-- Public columns only. security_invoker = true: RLS of the caller applies, so this view can never
-- widen access (anon sees no rows; an owner sees their own packs). Anonymous verification goes
-- through get_public_pack(slug), which looks up one pack by its unguessable slug and cannot be
-- used to enumerate packs.
create or replace view public.public_packs with (security_invoker = true) as
  select public_slug, version, manifest, manifest_sha256, tsr, tsa, tsa_time, created_at
  from public.packs
  where public_slug is not null;

grant select on public.public_packs to anon, authenticated;

create or replace function public.get_public_pack(slug text)
returns table (
  public_slug text,
  version int,
  manifest jsonb,
  manifest_sha256 text,
  tsr text,
  tsa text,
  tsa_time timestamptz,
  created_at timestamptz
)
language sql
security definer
stable
set search_path = ''
as $$
  select p.public_slug, p.version, p.manifest, p.manifest_sha256, p.tsr, p.tsa, p.tsa_time, p.created_at
  from public.packs p
  where p.public_slug = slug
  limit 1;
$$;

revoke all on function public.get_public_pack(text) from public;
grant execute on function public.get_public_pack(text) to anon, authenticated;
