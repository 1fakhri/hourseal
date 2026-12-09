-- Security review gate 2, L-N2 (partial) and L12: anonymous users who never opened a case (or whose cases are gone)
-- were never deleted. The daily purge cron (/api/cron/purge-demo, service role) now also calls this function.
--
-- One statement decides and deletes, so no case can be created between "owns no case" and the delete:
--  * `not exists` is checked in the same statement as the delete;
--  * the user rows are locked `for update skip locked`: a user whose row is held by an in-flight case insert (the
--    foreign key below takes a key-share lock on it) is skipped this run;
--  * the foreign key makes an insert that comes after the delete fail instead of leaving a case with no owner.
-- NOT VALID: rows written before this migration are not re-checked (an orphan from before stays as it is); every new
-- or updated row is.

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cases_owner_fkey' and conrelid = 'public.cases'::regclass) then
    alter table public.cases add constraint cases_owner_fkey foreign key (owner) references auth.users (id) not valid;
  end if;
end
$$;

create or replace function public.purge_stale_anonymous_users(p_older_than_days integer default 7, p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_older_than_days is null or p_older_than_days < 1 then
    raise exception 'p_older_than_days must be at least 1';
  end if;
  with doomed as (
    select u.id
    from auth.users u
    where u.is_anonymous
      and u.created_at < now() - make_interval(days => p_older_than_days)
      and not exists (select 1 from public.cases c where c.owner = u.id)
    order by u.created_at
    limit greatest(0, least(coalesce(p_limit, 500), 5000))
    for update of u skip locked
  )
  delete from auth.users u
  using doomed
  where u.id = doomed.id;
  get diagnostics n = row_count;
  return n;
end
$$;

-- service role only: never callable by a visitor
revoke all on function public.purge_stale_anonymous_users(integer, integer) from public, anon, authenticated;
grant execute on function public.purge_stale_anonymous_users(integer, integer) to service_role;
