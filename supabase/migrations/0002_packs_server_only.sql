-- Packs are written only by the server (service role) after TSA verification.
-- Clients get read access to their own packs and no insert path.
drop policy if exists packs_owner_insert on public.packs;
revoke insert, update, delete on public.packs from authenticated;

alter table public.packs
  alter column case_id set not null,
  alter column version set not null,
  alter column manifest set not null,
  alter column manifest_sha256 set not null,
  alter column public_slug set not null;

alter table public.packs
  drop constraint if exists packs_prev_same_case_fk,
  drop constraint if exists packs_public_slug_format,
  drop constraint if exists packs_id_case_key,
  drop constraint if exists packs_case_version_key;

alter table public.packs
  add constraint packs_case_version_key unique (case_id, version),
  add constraint packs_id_case_key unique (id, case_id),
  add constraint packs_public_slug_format check (public_slug ~ '^[A-Za-z0-9_-]{22,}$'),
  add constraint packs_prev_same_case_fk foreign key (prev_pack_id, case_id) references public.packs (id, case_id);
