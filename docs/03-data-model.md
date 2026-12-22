# Data model

Postgres (Supabase). IDs are `uuid` unless noted; all tables have `created_at timestamptz default now()`.
SteamIDs are stored as `text` (SteamID64 exceeds JS safe integers).
Migrations: `db/migrations/` (how they are applied: [lib/db/README.md](../lib/db/README.md)).

Integrity enforced in the database (Phase 1):
- **Mix lobby (M1-5):** titles are 2–60 non-whitespace characters. The participant `before insert` trigger locks the mix, requires `open` status and an active member of that group, then counts in a separate volatile statement before allowing at most ten. Participant deletes are allowed only while open, except during a mix/group cascade; group deletion cascades through memberships and mixes. Realtime lobby rows are ordered by `created_at, player_id`.
- **Status transitions:** `open → balancing` requires ten participants; `balancing → voting` requires exactly three published variants in the latest generation and no other published set. `balancing → open` deletes unpublished variants and clears their snapshots/config in the same transaction. Existing voting/locked/cancelled edges are unchanged; `played` and `cancelled` are terminal.
- **Variant lifecycle (M1-6):** create, re-roll, approve and swap RPCs lock the mix row and re-check status/generation. Re-roll rejects the current unpublished set and cannot reuse any split already shown; numbers continue 4–6, 7–9, etc. Once any variant is published, no variant can be added/deleted, unpublished, or have its team/score details changed. Rejected variants cannot be published later. Browser roles can read only published variants.
- **1:1 swaps (D39):** `swap_mix_participant` is the single write path for `balancing`, `voting` and `locked`: the leaver must be in the mix and the replacement an active group member not already in it. The transaction removes the leaver's vote, replaces their player ID in the participant row and every variant's same team slot, preserves scores, marks the inherited skill snapshot, and appends `mixes.swap_log`. Direct participant deletes remain guarded by the M1-5 trigger.
- **Only active group members join a mix:** the same trigger copies the mix's `group_id` and rejects players whose membership is closed; the composite fks make a participant from another group impossible.
- **Votes:** `(mix_id, voter_id)` references `mix_participants` (only participants vote); `(variant_id, mix_id)` references `variants (id, mix_id)` (only a variant of the same mix). Same composite key pins `mixes.chosen_variant_id` to the mix.
- **RLS:** enabled on all tables (incl. `groups`, `group_members`); browsers see only published variants and their players. Column grants hide `players.is_site_admin`, `players.last_login_at`, `players.discord_user_id`, `groups.discord_settings` and the balancing inputs on `mixes` (`balance_config`, `swap_log`); new columns stay private by default. Results, stats and payloads are not browser-readable at all (D46). The service role bypasses RLS.
- **Realtime publication:** `mixes`, `mix_participants`, `variants`, `votes`.

```mermaid
erDiagram
  groups ||--o{ group_members : has
  players ||--o{ group_members : "member of"
  groups ||--o{ mixes : organizes
  group_members ||--o{ mix_participants : joins
  mixes ||--o{ mix_participants : has
  mixes ||--o{ variants : proposes
  variants ||--o{ variant_players : contains
  mixes ||--o{ votes : receives
  variants ||--o{ votes : for
  mixes ||--o{ matches : "played as"
  matches ||--o{ match_player_stats : has
  matches ||--o{ rounds : has
  matches ||--|| match_payloads : "raw parse"
  players ||--o{ match_player_stats : "played in"
```

## groups
A friend group using the app (D18). Everything mix-related belongs to one group.
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| slug | text unique | URL part, `a-z0-9-`, 3–40 chars |
| name | text | 2–60 chars |
| faceit_club_url | text null | FACEIT Club where the group plays (D17); must start with `https://(www.)faceit.com/` |
| faceit_club_id | text null | parsed from the link / Data API, to list club matches (M2-2) and exclude them from form F |
| discord_guild_id | text unique null | Discord server linked to the group (Phase 5) |
| discord_settings | jsonb | bot settings: lobby / team A / team B voice channel ids, notification channel |
| created_by | uuid fk players | becomes the first group admin (insert trigger, D36) |

## group_members
| column | type | notes |
|---|---|---|
| group_id | uuid fk | pk (group_id, player_id) |
| player_id | uuid fk | |
| role | text | `admin` · `member`; an update that would leave the group without an active admin is rejected (trigger, D36) |
| manual_skill_override | int null | group admin's fallback ELO (600–2500) if FACEIT data is missing |
| added_by | uuid fk players null | |
| joined_at | timestamptz | |
| left_at | timestamptz null | set instead of deleting, so past mixes still resolve; only `left_at is null` members can join mixes |

## players
One Steam identity across the whole app (can be in several groups).
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| steam_id | text unique not null | SteamID64 (17 digits, checked) |
| display_name | text | from Steam, refreshable |
| avatar_url | text | |
| faceit_player_id | text unique null | resolved from SteamID via FACEIT API |
| faceit_nickname | text null | |
| discord_user_id | text unique null | linked via Discord OAuth (Phase 5) |
| preferred_role | text check in ('awp','rifle','any') | default `any` |
| is_site_admin | bool default false | platform admin (bootstrap: `ADMIN_STEAM_IDS`) |
| last_login_at | timestamptz null | null = added by an admin, never logged in |

## mixes
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| group_id | uuid fk groups | |
| title | text | e.g. "Mix #12 — Friday" |
| scheduled_at | timestamptz null | |
| status | text | `open` · `balancing` · `voting` · `locked` · `played` · `cancelled` |
| created_by | uuid fk players | |
| chosen_variant_id | uuid fk variants null | set when locked |
| balance_config | jsonb | resolved config used for generation (for reproducibility) |
| swap_log | jsonb array | from/to/admin names and IDs plus timestamp; public lineup-change history |
| archive_source / archive_key | text null | both set for an archived evening; unique key within a group. An archive records one real lineup and no votes. |

## mix_participants
| column | type | notes |
|---|---|---|
| mix_id | uuid fk | pk (mix_id, player_id) |
| player_id | uuid fk | |
| group_id | uuid | copied from the mix by the insert trigger; fks to `mixes (id, group_id)` and `group_members (group_id, player_id)` |
| added_by | uuid fk players | self or admin |
| skill_snapshot | jsonb null | original inputs + `SkillBreakdown`, resolved E source, form availability and final S; null until generated or after reopening sign-ups |

## variants
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| mix_id | uuid fk | |
| number | smallint | ordinary mixes start at 1..3 and increment by three per re-roll; archives have one real lineup |
| generation | integer | current/rejected set sequence, starts at 1 |
| is_published | bool | |
| rejected_at | timestamptz null | marks an unpublished set rejected by re-roll |
| split_key | text | canonical team split key; compared against every split already shown |
| details | jsonb | engine labels, ranks, penalties, duo/pair notes and candidate count |
| team_a_score / team_b_score | numeric | summed / averaged skill |
| win_prob_a | numeric | 0..1 |
| penalty | numeric | pairing penalty (debug/explanation) |

## variant_players
| column | type | notes |
|---|---|---|
| variant_id | uuid fk | pk (variant_id, player_id) |
| player_id | uuid fk | |
| team | char(1) | `A` / `B` |

Variant and player-row triggers serialize on the owning mix. Swapping may update a published
variant's `player_id` only after the participant row has been replaced by the swap function; the
team slot and all stored scores remain frozen. Reopening before approval removes unpublished rows
and their player rows by cascade, clears `skill_snapshot`, and resets `balance_config` to `{}`.

## votes
| column | type | notes |
|---|---|---|
| mix_id | uuid fk | pk (mix_id, voter_id): one vote per player per mix |
| voter_id | uuid fk players | must be a participant |
| variant_id | uuid fk | |
| cast_by | uuid fk players | = voter_id, or an admin voting on their behalf |
| updated_at | timestamptz | |

## matches
One row per map played. A map may have **only a score** (manual entry, no player stats): FACEIT
and demos are optional sources (D21), so every stats table below is optional per match.
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| mix_id | uuid fk null | null = standalone upload |
| map_number | int | 1-based order within a mix; unique with `mix_id`, at most 30 (D46) |
| map_name | text null | e.g. `de_mirage`; may be unknown for a manual result |
| played_at | timestamptz | from FACEIT / demo header / manual |
| score_a / score_b | smallint | Team A / B as in the locked variant |
| winner | char(1) null | generated from scores: `A` / `B` / null for a draw |
| source | text | `faceit` · `manual` · `demo` (how the result got in; stats may be added later from another source) |
| stats_origin | text null | `popflash` for historical player lines attached to a manual result; never mislabel a Popflash map as a demo or FACEIT import |
| source_reference | text null | original source map id, unique within a mix |
| faceit_match_id | text null | FACEIT room/match id when imported ; once per group, by trigger (D46) |
| demo_hash | text null | dedupe; once per group, by trigger (D46) |
| demo_recorder_id | uuid fk players null | whose POV demo |
| parser_version | text null | so stats can be recomputed after formula changes |
| uploaded_by | uuid fk players null | null for automated imports |

Browser roles can neither read nor write results, stats, and payloads (D46); pages read them on the server. Manual entry uses
`record_manual_mix_results`: a group admin supplies one or more map scores for a locked mix; the
database inserts all maps and marks the mix `played` in one transaction. A transition to `played`
requires at least one stored match. Player stats and payloads can remain absent.

## match_player_stats
| column | type | notes |
|---|---|---|
| match_id | uuid fk | pk (match_id, player_id) |
| player_id | uuid fk | |
| team | char(1) | |
| kills, deaths, assists | smallint | |
| damage | int | total damage to enemies (capped at victim HP) |
| rounds | smallint | rounds played |
| adr | numeric | |
| hs_kills | smallint | |
| kast_rounds | smallint | rounds with Kill/Assist/Survived/Traded |
| first_kills, first_deaths | smallint | opening duels |
| trade_kills, traded_deaths | smallint | |
| multi_2k … multi_5k | smallint | |
| clutch_attempts, clutch_wins | smallint | 1vX |
| utility_damage | int | HE + molotov |
| enemies_flashed, flash_assists | smallint | |
| rating | numeric | mixer rating (HLTV 2.0-style approximation) |
| raw | jsonb | anything extra, for future stats without a migration |

## match_payloads
The document-style part: the full parser output for a match, kept so stats can be recomputed.
| column | type | notes |
|---|---|---|
| match_id | uuid pk fk | |
| parser_version | text | |
| payload | jsonb | per-round kills/damage/economy/alive counts, everything the stat formulas need |

Why this is not a separate document database: see [decisions D12](08-decisions.md#d12-mix-analysis-data-postgres-with-jsonb-not-a-separate-document-db).

## rounds
| column | type | notes |
|---|---|---|
| match_id | uuid fk | pk (match_id, number) |
| number | smallint | |
| winner | char(1) | |
| reason | text | elimination / bomb_exploded / defused / time |
| ct_team | char(1) | which of A/B was CT |

## Derived views (no extra storage)
- `player_mix_summary`: per player aggregates over all mix matches (maps, W/L, avg rating, ADR, K/D, KAST%).
- `player_recent_mix_rating`: rating over the last N mix maps, used by balancing.
