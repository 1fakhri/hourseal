-- 0005 revoked default function privileges from anon/authenticated only; PUBLIC keeps the built-in EXECUTE
-- on new functions. Revoke it for future functions too. get_public_pack keeps its explicit anon grant (0001).
alter default privileges for role postgres in schema public revoke execute on functions from public;

-- cases are looked up by owner (RLS policy, the per-owner cap trigger, the purge).
create index if not exists cases_owner_idx on public.cases (owner);
