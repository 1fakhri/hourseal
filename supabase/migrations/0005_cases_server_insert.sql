-- M1 + L10. Real cases are created only by the server (POST /api/case, service role) behind the rate
-- limiter. Clients (anon and authenticated, anonymous sessions included) can no longer insert into
-- public.cases through PostgREST, which was an unlimited way to fill the free-tier database.
-- Applied inside a transaction by scripts/apply-migration.mjs.

drop policy if exists cases_owner_insert on public.cases;

-- L10: Supabase's default table privileges are broader than the app needs. Keep exactly what the RLS
-- policies use: authenticated reads its own cases (cases_owner_select; the server's session check reads
-- through the user's token) and its own packs (packs_owner_select). No client write privileges at all.
revoke all on public.cases from anon, authenticated;
grant select on public.cases to authenticated;
revoke all on public.packs from anon, authenticated;
grant select on public.packs to authenticated;
-- Nothing in the app reads this view through PostgREST (anonymous verify uses get_public_pack(slug)).
revoke all on public.public_packs from anon, authenticated;

-- Future tables made by migrations do not get open grants by default.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

-- Defense in depth: even a service-role bug or a leaked grant cannot give one owner an unbounded number of
-- real cases. Demo rows (is_demo = true, purged after 7 days, own limiter) are not counted.
create or replace function public.cases_cap_per_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.is_demo, false) = false
     and (select count(*) from public.cases c where c.owner = new.owner and coalesce(c.is_demo, false) = false) >= 50 then
    raise exception 'case limit reached' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function public.cases_cap_per_owner() from public, anon, authenticated;

drop trigger if exists cases_cap_per_owner on public.cases;
create trigger cases_cap_per_owner
  before insert on public.cases
  for each row execute function public.cases_cap_per_owner();
