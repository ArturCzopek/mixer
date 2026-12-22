-- Security audit 2026-12-22: any Steam account can own a group, so what one group can store is
-- capped to protect the free-tier database. The limits sit far above a real group's use.

create function public.limit_mixes_per_group() returns trigger
language plpgsql volatile
set search_path = ''
as $$
begin
  if new.archive_source is not null then
    return new; -- historical import, run by the owner's script
  end if;
  perform pg_advisory_xact_lock(hashtext('mixes_per_group:' || new.group_id::text));
  if (select count(*) from public.mixes where group_id = new.group_id
        and status in ('open', 'balancing', 'voting', 'locked')) >= 10
     or (select count(*) from public.mixes where group_id = new.group_id
        and archive_source is null and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'too many mixes in this group' using errcode = 'program_limit_exceeded';
  end if;
  return new;
end;
$$;

create trigger mixes_per_group_limit
  before insert on public.mixes
  for each row execute function public.limit_mixes_per_group();

-- Closed memberships count too: otherwise add + remove would create players without end.
create function public.limit_members_per_group() returns trigger
language plpgsql volatile
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('members_per_group:' || new.group_id::text));
  if not exists (select 1 from public.group_members
        where group_id = new.group_id and player_id = new.player_id)
     and (select count(*) from public.group_members where group_id = new.group_id) >= 100 then
    raise exception 'too many members in this group' using errcode = 'program_limit_exceeded';
  end if;
  return new;
end;
$$;

create trigger group_members_limit
  before insert on public.group_members
  for each row execute function public.limit_members_per_group();

-- Same cap as a FACEIT import (30 rooms). Not validated, so existing rows cannot block the migration.
alter table public.matches add constraint matches_map_number_limit
  check (map_number <= 30) not valid;

revoke execute on function public.limit_mixes_per_group() from public, anon, authenticated;
revoke execute on function public.limit_members_per_group() from public, anon, authenticated;
