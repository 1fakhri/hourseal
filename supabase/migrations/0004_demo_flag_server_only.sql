-- is_demo is set only by the server (/api/demo-case, service role). A client insert may not turn it on:
-- the insert policy now requires is_demo to be false or absent, and the column privilege is narrowed so
-- authenticated clients can insert only owner and country (default is_demo = false applies).
drop policy if exists cases_owner_insert on public.cases;
create policy cases_owner_insert on public.cases
  for insert to authenticated
  with check (owner = (select auth.uid()) and coalesce(is_demo, false) = false);

revoke insert on public.cases from authenticated;
grant insert (owner, country) on public.cases to authenticated;
