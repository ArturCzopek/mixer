-- Security audit 2026-12-22: a FACEIT room or a demo was unique across the whole database, so any
-- other group that imported a room first blocked the import for the group that really played it.
-- The rule is now "once per group", kept by one trigger for both identifiers.
drop index public.matches_faceit_id_unique;
alter table public.matches drop constraint matches_faceit_match_id_map_number_key;
alter table public.matches drop constraint matches_demo_hash_key;
create index matches_faceit_match_id_idx on public.matches (faceit_match_id)
  where faceit_match_id is not null;
create index matches_demo_hash_idx on public.matches (demo_hash) where demo_hash is not null;

create function public.guard_match_source_per_group() returns trigger
language plpgsql volatile
set search_path = ''
as $$
declare
  v_group uuid;
begin
  if new.faceit_match_id is null and new.demo_hash is null then
    return new;
  end if;
  select m.group_id into v_group from public.mixes m where m.id = new.mix_id;
  -- Serialize one group's imports so two parallel requests cannot both pass the check.
  perform pg_advisory_xact_lock(hashtext('match_source:' || coalesce(v_group::text, '')));
  if exists (
    select 1 from public.matches r left join public.mixes m on m.id = r.mix_id
    where r.id <> new.id and m.group_id is not distinct from v_group
      and (r.faceit_match_id = new.faceit_match_id or r.demo_hash = new.demo_hash)
  ) then
    raise exception 'this group already has this FACEIT room or demo'
      using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

create trigger matches_source_per_group
  before insert or update of faceit_match_id, demo_hash, mix_id on public.matches
  for each row execute function public.guard_match_source_per_group();

revoke execute on function public.guard_match_source_per_group() from public, anon, authenticated;
