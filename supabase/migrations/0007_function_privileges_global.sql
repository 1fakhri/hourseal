-- 0006's per-schema form had no effect: per-schema default privileges are added to the global defaults,
-- so PUBLIC kept the built-in EXECUTE on new functions. Revoke it in the global form.
-- get_public_pack keeps its explicit grant to anon/authenticated (0001). Verified by
-- scripts/check-function-privileges.mjs (a throwaway function in a rolled-back transaction).
alter default privileges for role postgres revoke execute on functions from public;

-- supabase_admin (platform role) also creates objects in some projects; do the same when we may.
do $$
begin
  if pg_has_role(current_user, 'supabase_admin', 'member') then
    alter default privileges for role supabase_admin revoke execute on functions from public;
  end if;
end
$$;
