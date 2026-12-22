-- Security audit 2026-12-22: per-group uniqueness of rooms/demos and storage caps.
do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000901';
  v_group uuid := '00000000-0000-4000-8000-000000000902';
  v_other uuid := '00000000-0000-4000-8000-000000000903';
  v_mix uuid := '00000000-0000-4000-8000-000000000904';
  v_other_mix uuid := '00000000-0000-4000-8000-000000000905';
  v_player uuid;
  v_failed boolean;
begin
  insert into public.players (id, steam_id) values (v_owner, '76561190000000901');
  insert into public.groups (id, slug, name, created_by) values
    (v_group, 'abuse-a', 'Abuse A', v_owner), (v_other, 'abuse-b', 'Abuse B', v_owner);
  insert into public.mixes (id, group_id, title, created_by) values
    (v_mix, v_group, 'Mix A', v_owner), (v_other_mix, v_other, 'Mix B', v_owner);

  insert into public.matches (mix_id, map_number, score_a, score_b, source, faceit_match_id, demo_hash)
    values (v_other_mix, 1, 13, 5, 'faceit', '1-room', repeat('c', 64));
  insert into public.matches (mix_id, map_number, score_a, score_b, source, faceit_match_id, demo_hash)
    values (v_mix, 1, 13, 5, 'faceit', '1-room', repeat('c', 64));
  v_failed := false;
  begin
    insert into public.matches (mix_id, map_number, score_a, score_b, source, faceit_match_id)
      values (v_mix, 2, 13, 5, 'faceit', '1-room');
  exception when unique_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: one group saved a room twice'; end if;
  v_failed := false;
  begin
    insert into public.matches (mix_id, map_number, score_a, score_b, source, demo_hash)
      values (v_mix, 2, 13, 5, 'manual', repeat('c', 64));
  exception when unique_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: one group saved a demo twice'; end if;
  v_failed := false;
  begin
    insert into public.matches (mix_id, map_number, score_a, score_b, source)
      values (v_mix, 31, 13, 5, 'manual');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: a mix took more than 30 maps'; end if;

  for i in 2..10 loop
    insert into public.mixes (group_id, title, created_by) values (v_group, 'Mix ' || i, v_owner);
  end loop;
  v_failed := false;
  begin
    insert into public.mixes (group_id, title, created_by) values (v_group, 'Mix 11', v_owner);
  exception when program_limit_exceeded then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: eleventh active mix'; end if;
  for i in 11..20 loop
    update public.mixes set status = 'cancelled' where id =
      (select id from public.mixes where group_id = v_group and status = 'open' limit 1);
    insert into public.mixes (group_id, title, created_by) values (v_group, 'Mix ' || i, v_owner);
  end loop;
  update public.mixes set status = 'cancelled' where group_id = v_group and status = 'open';
  v_failed := false;
  begin
    insert into public.mixes (group_id, title, created_by) values (v_group, 'Mix 21', v_owner);
  exception when program_limit_exceeded then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: twenty-first mix in a day'; end if;

  for i in 1..99 loop
    insert into public.players (steam_id) values ('7656119100000' || lpad(i::text, 4, '0'))
      returning id into v_player;
    insert into public.group_members (group_id, player_id) values (v_group, v_player);
  end loop;
  insert into public.group_members (group_id, player_id) values (v_group, v_player)
    on conflict (group_id, player_id) do nothing; -- an existing member is not a new one
  insert into public.players (steam_id) values ('76561191000009999') returning id into v_player;
  v_failed := false;
  begin
    insert into public.group_members (group_id, player_id) values (v_group, v_player);
  exception when program_limit_exceeded then v_failed := true;
  end;
  if not v_failed then raise exception 'ASSERT: a group took more than 100 members'; end if;
end;
$$;
