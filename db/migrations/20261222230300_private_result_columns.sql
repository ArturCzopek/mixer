-- Security audit 2026-12-22: browsers use the publishable key only for realtime on mixes,
-- mix_participants, variants and votes; pages read everything else on the server. Results, demo
-- evidence, balancing inputs and Discord ids are therefore no longer readable with that key.
revoke select on table public.matches, public.match_player_stats, public.match_payloads
  from public, anon, authenticated;
drop policy "public read" on public.matches;
drop policy "public read" on public.match_player_stats;
drop policy "public read" on public.match_payloads;

-- Column grants, as for players and groups: columns added later stay private by default.
revoke select on table public.mixes from public, anon, authenticated;
grant select (id, group_id, title, status, scheduled_at, created_by, chosen_variant_id,
  locked_at, match_started_at, created_at)
  on table public.mixes to anon, authenticated;

revoke select (discord_user_id) on table public.players from public, anon, authenticated;
