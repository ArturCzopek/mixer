# Decision log

Short records of *why*. Newest at the bottom. Status: Accepted / Proposed / Superseded.

## D1. Hosted on free tiers (Vercel + Supabase), not self-hosted, Accepted
~10 mixes/year and ~15 users. Paying for or maintaining a server is not justified.
Consequence: design around free-tier limits (inactivity pause, 4.5 MB request bodies). See [architecture](02-architecture.md#free-tier-constraints-to-design-around).

## D2. Steam OpenID + own session cookie; writes via server, public realtime reads, Accepted
Steam has no OAuth2 for third parties. Instead of bridging Steam identities into Supabase Auth,
the server owns all writes (service role) and checks permissions in TypeScript. Browsers only
*read* realtime tables through RLS `select` policies. Simpler, one place for authorization.

## D3. Realtime: Supabase Realtime, not Kafka, Accepted
Kafka was considered for live voting. Rejected because:
- Kafka is a server-to-server log. Browsers cannot talk to it directly, so we would still need a
  WebSocket layer in front of it.
- It needs an always-on broker (JVM/containers), which conflicts with free, serverless hosting and "nothing to maintain".
- Our load is ~10 people clicking a few times. A database with change notifications is enough.

Supabase Realtime streams Postgres changes over WebSockets and is already part of our DB.

## D4. Balancing on FACEIT ELO + FACEIT form + mix form, Accepted
Group preference: FACEIT ELO reflects skill better than Premier. Recent form adjusts it, and
performance in our own mixes matters most once we have data. All in ELO units for readability. See [team balancing](04-team-balancing.md).

## D5. Leetify for display only, Accepted
Leetify API terms: no storing, no recalculating, no renaming metrics, attribution required.
So Leetify cannot feed stored balancing snapshots or our rating. It powers the FACEIT/Premier tabs on profiles, live.
D42 later adds an owner-requested, separately labelled mean of the visible rating window.

## D6. Our own demo parsing instead of uploading demos to Leetify, Accepted
Leetify manual uploads are Pro-only, visible only to the uploader, not counted in profiles, and
there is no public upload API. Parsing ourselves with demoparser2 gives the whole group shared stats.

## D7. Parse demos in the browser (WASM), Proposed (pending spike S4)
Avoids upload size limits and storage costs; only ~50 KB of stats reach the server.
Fallback: Python CLI with the same output format.

## D8. Demo source: Valve Private MM first (Path A), own server optional (Path B), Superseded by D17
*Update 2026-09-24:* within Path A we record POV ourselves (A2); downloading from the client (A1) is not assumed.
We keep queueing on Valve servers (free, no setup). POV recording is the guaranteed fallback.
DatHost + MatchZy remains an option if forgetting to record or POV accuracy becomes a problem.

## D9. No map veto in the app, Accepted (reason updated by D17)
With FACEIT the Club queue runs the map veto. (Original reason: in Private Matchmaking the map is chosen in-game (after the recent CS2 update the client picks from
the remaining pool). A veto in the app would not be binding.)

## D10. English UI, Polish conversation, Accepted
UI text and code in English.

## D11. "Mixer Rating" instead of "HLTV rating", Accepted
HLTV published the *structure* of Rating 3.0 (six sub-ratings incl. Round Swing and eco adjustment),
but not the exact weights or their win-probability model. v1 uses a known approximation of Rating 2.0 (Mixer Rating 2),
and v2 follows the 3.0 structure with our own simplified models (Mixer Rating 3). The name is our own to
avoid implying it is the official number.

## D12. Mix analysis data: Postgres with jsonb, not a separate document DB, Accepted
Considered: a document database (e.g. MongoDB) for parsed matches. Rejected because:
- Our data is relational at the core: players ↔ mixes ↔ matches ↔ stats. Profiles and leaderboards are joins and aggregates, which SQL does well.
- Postgres `jsonb` gives the document part anyway: the full parser output lives in `match_payloads.payload`, is queryable, and needs no schema migration when we add fields.
- A second database means a second free tier to keep alive, a second connection and no joins across them.

## D13. FACEIT form over the last 30 days, not the last N matches, Accepted
Players play very different volumes. A time window reflects "current form" consistently. Shrinkage
toward baseline handles players with few matches. See [team balancing](04-team-balancing.md#f-recent-faceit-form).

## D14. One recorder, optional backup, Superseded by D17
One POV recording is enough. The backup only protects against the recorder crashing or reconnecting
(recording stops). No private-match demo download is assumed.

## D15. Pair rule only for a clear duo, Accepted
Owner feedback (2026-09-24): splitting "best with 2nd best" and "worst with 2nd worst" is not a
general rule. It applies only when two players clearly stand out: within 100 of each other and at
least 200 away from the next player (S, ELO points). Middle-pair penalties were removed. See
[team balancing](04-team-balancing.md#4-pairing-rules).

## D16. FACEIT match rating instead of K/D for FACEIT form, Accepted
K/D ignores damage and impact. F uses a per-match rating in the Mixer Rating 2 shape built from
FACEIT stats (KAST fixed), compared with the player's own older matches.

## D17. Mixes are played on a private FACEIT Club queue, Accepted (2026-09-24)
Everyone has FACEIT; it brings anti-cheat, map veto and a demo + stats API for every match.
- **Stats:** FACEIT Data API per map (`/matches/{id}/stats`) is the primary source. No recorder.
- **Demos:** optional extra; the owner downloads them from the match room and uploads manually
  (parsed in the browser, never stored on our server). Automatic download (Downloads API) not needed.
- **Teams:** our app balances + the group votes; in the FACEIT lobby the captains pick exactly the
  voted lineup (group agreement). The app warns if FACEIT teams differ. In-app captain draft later (M4-5).
- Still to verify in S5: club matches vs main FACEIT ELO (matters for form F: exclude club matches
  from F if they show up in history), and club match stats via the Data API.
See [demo pipeline](05-demo-pipeline.md#path-c-faceit-club-queue-chosen-d17).

## D18. Several groups in one app, Accepted (2026-09-24)
Built for our group first, but other friend groups may use it. Modelled now, while the tables are
empty, instead of retrofitting `group_id` later.
- `groups` (name, slug, FACEIT Club link, Discord server) and `group_members` (`admin` / `member`).
  Mixes belong to a group; only **active** members of that group can join (DB-enforced).
- A player is one Steam identity across groups. `players.is_site_admin` is the platform admin;
  group roles are checked per request in server code (not stored in the session cookie).
- Membership is closed (`left_at`), never deleted, so history keeps resolving. The fallback ELO
  (`manual_skill_override`) is per group and accepts 600–2500 (Artur, 2026-09-28).
- Everything stays publicly readable (D2). Private groups would need per-player Supabase JWTs or
  server-proxied realtime: not planned.

## D19. Discord: one site-wide bot, per-group server link, REST-only voice moves, Accepted (2026-09-24)
Owner wants players moved to team voice channels when a match starts and back to the lobby when it
ends. Discord's REST API can move a member who is already in voice (`PATCH /guilds/{guild}/members/{user}`
with `channel_id`, permission Move Members), so no always-on gateway process is needed (fits D1).
Players link their Discord account once (OAuth2 `identify`). Triggers: admin buttons always;
automatic via FACEIT webhooks only if club match events are available (spike S6).

## D20. FACEIT Data API terms, Accepted with a caveat (2026-09-24)
The FACEIT developer terms page (docs.faceit.com) is not reachable from the sandbox; web search found
no clause against storing data. Known limits: 20 requests/s per key (response headers, S3) and a
reported 10 000 requests/hour (429 until the next full hour). What we store is small and derived:
the ELO/form snapshot at balancing time and per-map stats of our own mixes, fetched by a server key
that only reads public data. Short caches (minutes) for everything else. If FACEIT terms or FACEIT
support object, we can drop stored FACEIT stats and keep only our own results (manual fallback, M2-3).

## D21. FACEIT is the preferred source, never a requirement, Accepted (2026-09-24)
Owner: mixes of a group should ideally be played on that group's FACEIT Club and synced from it,
but a group may have no FACEIT Club, and a mix may have no FACEIT room or no data at all.
- `groups.faceit_club_url` is optional (asked for at group creation, can be added later).
- Every mix can get a **manual result** (maps + scores); player stats per map are optional and can
  come from a FACEIT import or a manually uploaded demo (M4-6), in any order.
- Balancing does not depend on it: E falls back to `group_members.manual_skill_override`, F is 0
  without FACEIT history, M uses only maps that have player stats.
- Seed data for our own group (`db/seed/roster.json`) is just the first group, loaded in M1-G.

## D22. Balancing is explainable, weights configurable per group later, Accepted (2026-09-25)
Owner: the algorithm is a first version; players must see how each variant was calculated, and the
weight of each factor should be adjustable later, ideally per group.
- Now (M1-4b, M1-6): the engine returns the full reasoning (E source, F window vs baseline, shrinkage,
  clamping, M, cost split per rule) and the variant page shows it to everyone. `skill_snapshot` and
  `mixes.balance_config` keep it reproducible.
- `BalanceConfig.weights` (`elo`, `faceitForm`, `mixForm`, default 1): `S = wE·E + wF·F + wM·M`.
- Later (M4-7): `groups.balance_config` overrides site defaults; mixes copy the resolved config.

## D23. Roles for mixes and demos, Accepted (2026-09-25)
- Group admins (and the site admin) create and manage mixes of their group.
- Any active group member can upload a demo for a mix of that group (parsed in their browser, D6);
  group admins can delete uploads. Earlier notes saying "the owner uploads" mean "a member uploads".

## D24. Form weighs more than mix form, and asymmetrically by strength, Accepted (2026-09-25; asymmetry rule amended the same day)
Owner: mix form M gets the smallest weight, recent FACEIT form F more; a strong player in form gets
little extra ELO but a slump costs more, and a weaker player with even average-plus form gets extra
ELO (holding your own among stronger players is a lot), with a smaller penalty for a slump.
- Defaults `weights = { elo: 1, faceitForm: 1, mixForm: 0.5 }` (+ `activity`: 1 in D26, 0.5 since D30).
- Form uses our own FACEIT match rating, **not Leetify**: Leetify data must never be stored or
  recalculated (hard constraint), and FACEIT per-match stats are already fetched (M1-2).
- ~~`F` is scaled by `1 ∓ a·p` where `p` is the player's ELO position in tonight's lobby~~
  **Amended (owner feedback, 2026-09-25):** the asymmetry depends on the player's **absolute FACEIT
  ELO**, not on their position in tonight's lobby (a lobby-relative scale would treat the same player
  differently every evening). Two multipliers, interpolated linearly between anchor points in config
  (`form.asymmetry`) and flat outside them:

  | ELO | m+ (good form) | m− (slump) | best case (F_raw = +150) | worst case (F_raw = −150) |
  |---|---|---|---|---|
  | ≤ 1000 | 1.5 | 0.30 | +150 (final clamp) | −45 |
  | 1500 | 1.0 | 0.45 | +150 | −67.5 |
  | ≥ 2000 | 0.1 | 0.60 | +15 | −90 |

  `F = clamp(m±(E) · F_raw, ±F_max)` with `F_raw = clamp(β·(ratio^ − 1), ±F_max)`. A player above
  2000 gains at most +15 from form and loses up to −90; the lower the ELO, the bigger the gain
  multiplier and the smaller the slump multiplier. Worked examples in docs/04 §1.

## D25. Popflash history, amended by Artur (2026-09-29)
The original backtest kept Popflash maps only in fixtures. Artur later requested the full historical
archive in the group's results. The 71 maps are now imported as 29 clearly marked archived mixes;
two dates with a changed roster are split into separate mixes. Their results have `source = manual`
and their available player lines have `stats_origin = popflash`. They are never labeled as parsed
demos or FACEIT imports. No votes or alternative lineups were invented. Older maps without a real
KAST value use the documented assumed 72% when calculating Mixer Rating; the raw Popflash line is
retained for later extraction of fields already present. Historical `played_at` dates keep the
archive out of the current 30-day activity window.

## D26. Activity is its own term A, not a damper on F, Accepted (2026-09-25)
Owner: players who have barely played lately (below ~2 sessions a month) should not get full credit;
consider either weakening F for them or a separate activity term (small plus for regular play,
potentially a big minus for not playing).

**Chosen: a separate term A.** Reasons:
- F already weakens with few matches: shrinkage `k = 10` turns +30 % over 2 matches into +25 raw, and
  0 matches in the window give F = 0. A damper on F would count the same thing twice.
- Damping F can only pull F toward 0, and F = 0 means "counts at full ELO". The real problem with an
  inactive player is the opposite: **FACEIT ELO is frozen while they get rusty**, so ELO overstates
  them. Only a term of its own can express that minus.
- It is a separate, readable line in the "How was this calculated?" panel (D22) and can be switched
  off or re-weighted on its own (M4-7).

Definition (docs/04 §1 "A: activity"):
- **Session** = a run of matches where consecutive matches finished less than `sessionGapHours = 6`
  apart (an evening). Sources: every FACEIT match in the history (any mode, **including** club
  matches, unlike F) plus the player's mix maps entered in the app without FACEIT (D21).
- `s` = sessions that ended in the last `windowDays = 30` days. `A` is interpolated between anchors
  in config (`activity.anchors`) and flat outside them:

  | sessions in 30 days | 0 | 1 | 2 | 3 | 4 | 5 | ≥ 6 |
  |---|---|---|---|---|---|---|---|
  | A (ELO) | −60 | −40 | −20 | 0 | +5 | +10 | +15 |

  *Tuned by the owner the same day:* three sessions a month is neutral (was two) and not playing at
  all costs at most −60 (was −75).

- No data at all (no FACEIT history, no mix maps): A = 0, shown as "no activity data" (D21: never
  punish a missing FACEIT account).
- `S = wE·E + wF·F + wM·M + wA·A`, default `wA = 1` (0.5 since D30).

## D27. A mix evening is assembled from several FACEIT matches; demos stay in the browser, Accepted (2026-09-25)
On a FACEIT Club queue every map is its own match room (`best_of = 1` in all recorded matches), and a
mix evening can have any number of maps (3, 5, more). The app assembles them itself instead of asking
for one room link:
- **Candidates:** matches of the group's Club (`groups.faceit_club_id`; the listing endpoint is
  verified in S5) or, as a fallback, the union of the participants' `/players/{id}/history` since the
  lineup was locked.
- **Rules:** started after `locked_at`; started within **6 h** of the first candidate; **≥ 8 of the 10
  mix participants** in the match (either side). Teams map to A / B by majority of each faction.
  Stop at the next mix of the same group.
- **Admin confirms** the list (untick a match, add one by room link) before import; import is
  idempotent per `faceit_match_id`. Details: docs/05 "Assembling a mix evening", M2-2.
- **Demos:** the recorded match returns `demo_url` = a FACEIT CDN link to a zstd-compressed demo
  (`…/cs2/{match_id}-1-1.dem.zst`). Direct download is reserved for the Downloads API (signed URLs,
  separate application) and CORS for browsers is unverified (the sandbox proxy blocks the host). So we
  **show links** (match room + demo) and the member drops the downloaded `.dem.zst` into the in-browser
  parser (M4-6). Demos never touch our server; only the stats JSON does. If a browser can fetch
  `demo_url` directly (tested locally in S4/S5), the page may offer "Parse from FACEIT" as a shortcut,
  still entirely in the browser.

## D28. Mix page: join order, no duo badges, any number of maps, Accepted (2026-09-25)
Owner feedback on the design preview:
- **Player lists follow join order** (`mix_participants.created_at`), not ELO: in the lobby and in the
  locked lineup (each team in join order). Variant tabs keep teams sorted by S, because there the
  comparison between teams is the point.
- **"Top duo split" / "Bottom duo split" badges are gone from the UI.** The rule stays in the engine
  (D15) and is mentioned in the "How was this calculated?" panel when a duo exists.
- **Variant labels instead** (owner OK): "Most even" (lowest imbalance of the shown variants),
  "Fresh split" (fewest teammate pairs repeated from the group's previous mix; only with a previous
  mix) from the engine, and "Leading" (most votes, no label on a tie) from the live vote count.
  At most one variant carries each label.
- **Results handle N maps:** tabs "All maps" + one per map, each with its own scoreboard; the
  summary shows maps won and per-map score chips.
- **Match awards** in the spirit of Worms (M2-8): funny per-evening awards from FACEIT stats and, when
  a demo was parsed, from demo-only stats; each with a concrete stat and threshold.
- **2026-09-29 owner refinement:** played-map screens must show the selected map's score and winning
  team unmistakably. Historical mix list rows show results and, for a signed-in participant, own
  K/D and Mixer Rating; archived lineups do not repeat the obvious 10/10 count. Stored Popflash
  fields may power the same awards when present. Steam persona names are the displayed identity;
  FACEIT nicknames remain linked profile metadata.

## D29. Live evening tracking: FACEIT webhooks first, polling only while someone watches, Accepted (2026-09-25)
Owner: how does the site know that a mix map started on FACEIT; is there a live view?
- **Signal:** FACEIT App Studio webhooks (`match_object_created` / `match_status_ready` → room created
  or server ready; `match_status_finished` → map over; `match_demo_ready` → demo available) to
  `/api/webhooks/faceit` (static secret header), if a real Club test confirms delivery. The published
  webhook list has no knife-round or `match_status_ongoing` event (S6 desk research, 2026-10-02);
  `ready` must not trigger voice moves described as "after the knife round".
- **Fallback without webhooks:** Vercel Hobby cron runs once a day, so no server polling. Instead,
  while a locked mix page is open during the evening, the page asks our server every 60 s; the server
  asks FACEIT for the Club's ongoing / recent matches through a 60 s shared cache (ten viewers = one
  FACEIT call a minute). S6 confirmed HTTP 200 for the linked Club ID on the hub endpoint with empty
  lists; a real queue match must confirm that the lists actually populate.
  Player history remains a finished-match fallback. Nobody watching = no calls; the next visit catches
  up. An admin "Map started" button always works.
- **What "live" shows:** the evening timeline (map 1 done 13:10, map 2 **live** on Anubis since
  21:42, room link), players in the room vs the voted lineup, and finished maps imported right away
  (score + stats, D27 rules). A live round score only if FACEIT exposes it during the match (S6); the
  Data API documents final results only.
- **Push to browsers:** the server writes `matches` rows (`status` `ongoing` / `finished`), Supabase
  Realtime updates every open page (D3). The same "map started / finished" event later drives the
  Discord voice moves (D-3).
- Mix state stays `locked` while maps are being played; it becomes `played` when the admin closes the
  evening (or automatically 6 h after the last finished map).

## D30. Activity weight 0.5; every "last 30 days" is the 30 days before the mix, Accepted (2026-09-25)
- **Weights** (owner: "change them if it makes sense"): `activity` 1 → **0.5**. The backtest (T-1) is
  the only evidence and A made predictions slightly worse there, most likely because E was today's
  ELO; half weight keeps the rust signal the owner asked for while it cannot be validated. `mixForm`
  stays 0.5 until our own mix stats exist (M2-6), then 1 is the candidate (best with more maps).
- **Windows are anchored at the mix, never at today** (owner): form F, activity A and every
  "last 30 days" view (explanation panel, Leetify card) use the 30 days before the mix. The engine
  already takes `now` = balancing time and returns `windowFrom` / `windowTo`; the UI shows those dates.
  Views of a mix use its `scheduled_at` (fallback: the lineup lock, then the first map), so looking at
  a mix two weeks later shows the same numbers. Stored `skill_snapshot` keeps them reproducible.

## D31. Showcase page from one real popflash evening, Accepted (2026-09-25)
Owner wants a link to show the group a real example. `/demo` replays the popflash evening of
16.12.2024 through the real engine (`lib/showcase/`, generated by `backtest/demo-evening.ts` from the
backtest fixtures): real players, lineup, map scores and per-player lines; join times and votes are
made up and the page says so. It remains a static read-only showcase. The historical evening also
appears in the group archive under amended D25, with no invented votes.

## D32. Mix form M uses the same ELO asymmetry as F, Accepted (2026-09-25)
Owner: mix form should work like FACEIT form. A slump costs weaker players less and even slightly
good form lifts them more; for top players the opposite. `mixForm` now scales its raw value by
m+(E) / m−(E) from `config.mix.asymmetry` (same anchors as `form.asymmetry` by default, tuned
separately). Backtest on the 2024 popflash maps: log-loss 0.633 → 0.635 for E + F + 0.5·M, well
inside the noise (90 % CI of the difference includes 0), so this is a fairness choice the data
neither supports nor rules out. Owner noted the spread between strong and weak players grows.

## D33. Voting: public votes, moving a vote, closing, ties, pair spread, Accepted (2026-09-26)
Owner feedback on the voting flow:
- **Votes are public**: each variant lists who voted for it, plus who has not voted yet.
- **One vote per player per mix** (`votes` pk `mix_id, voter_id`): voting for another variant moves
  the vote. The button says "Vote", "Move Vote" or "Your Vote".
- **Closing**: never automatically on the 10th vote (a misclick could not be undone). A group admin
  closes it, or it closes by itself 60 minutes after the last vote once all ten have voted. Admins can
  reopen voting until the match starts.
- **Ties** between the top variants: a random pick seeded with the mix id (`lib/mix/voting.ts`), so
  everyone sees the same winner and it never changes on reload. The locked view says it was drawn.
- **Pair spread**: ideally no two players are teammates in all three variants. The engine keeps the
  most even split first and picks the other two to leave as few such pairs as possible, if the most
  expensive variant costs at most `pairSpread.maxExtraCost` = 3 pp more than the plain pick. Pairs it
  cannot split are named in the explanation (e.g. on 16.12.2024 splitting czopo + Nefcio costs 5.9 pp).

## D34. Polish UI as a toggle, Accepted (2026-09-26)
English stays the default; a flag toggle switches to Polish and is remembered in the `mixer.lang`
cookie (1 year) so the server renders the chosen language. All UI strings live in `lib/i18n/dict.ts`
(`en` defines the shape, `pl` must match). "Data Provided by Leetify" stays in English (required
attribution). Code, docs and data stay English.

## D35. Showcase uses the voted variant, live Leetify, Accepted (2026-09-26)
Amends D31. On /demo the locked lineup is the variant that won the made-up vote. The real 2024 lineup
and results remain visible for comparison. The Leetify card shows the last 30 days and is never
stored. D41 amends its cache policy. The /design/mix mock was removed.
## D36. Write path: authorize first, invariants in the database, Accepted (2026-09-27)
From M1-G on (audit task A2). Every server action starts with `requireSession` /
`requireGroupRole` (roles read from the DB per request, D18) before any read or write it does for
the caller, and validates its own arguments (bound action arguments come from the browser). Rules the
UI cannot guarantee live in the database, in the same statement as the write: the group creator
becomes its admin (insert trigger), a group always keeps one active admin (update trigger, locks the
group row so concurrent demotions serialize). Each action has a test that a missing session gives 401,
a missing role gives 403, and nothing is written in either case (`lib/groups/groups.test.ts`).

## D37. Approve variants before voting; no re-roll after approval, Accepted (2026-09-27)
Owner clarification:
- Close the ten-player participant list before generating the three proposed variants (`open` → `balancing`). This is the participant-list lock; the later `locked` state means the voted team lineup is final.
- During `balancing`, the group admin reviews the entire set: accept the three variants, or reject and re-roll. Previously shown splits remain excluded.
- Acceptance publishes the set and starts `voting`. The approved set cannot be regenerated, replaced or edited for the rest of that mix, even by an admin.
- Reopening voting before the match starts (D33) retains exactly the same approved variants; it does not return to `balancing` or restore re-roll.
- M1-6/M1-7 must enforce this on the server, including concurrent acceptance/re-roll requests and stale admin pages. Hiding the button is not sufficient.
- The showcase no longer offers re-roll during voting. M1-6 implements the production generation and publication guards; live migration/race verification remains pending.

## D38. Browser visibility: published variants only, private columns hidden, Accepted (2026-09-27)
Browser roles can read only published variants and their players. Column-level grants expose the approved public fields on `players` and `groups`, while hiding `players.is_site_admin`, `players.last_login_at`, and `groups.discord_settings`; new columns remain private until explicitly granted. The migration enforces row visibility with RLS and column visibility with grants, while `service_role` retains its direct access and RLS bypass.

## D39. Mix lobby rules and 1:1 swap after sign-ups close, Accepted (2026-09-27)
M1-5 enforces 2–60 non-whitespace-character titles, a hard ten-player cap, active-group-member sign-ups while status is `open`, and the staged status edges `open → balancing` (exactly ten participants), `balancing → open|voting`, `voting → locked`, `locked → voting|played`, and `open|balancing|voting|locked → cancelled`; `played` and `cancelled` are terminal. The lobby is shown in join order (`created_at, player_id`).

After sign-ups close, a group admin may replace a participant who drops out with one active group member, one for one, while the mix is `balancing`, `voting`, or `locked`. Amending D37: this does not regenerate or unapprove the split. M1-6's `swap_mix_participant` function locks the mix, updates `mix_participants.player_id`, removes the leaver's vote, preserves the same team slot in every variant, leaves stored scores unchanged, and records the swap for the UI. M1-5 adds no participant-update trigger; its delete guard remains in place.

## D40. Generation fallback when FACEIT data is missing, Accepted (2026-09-27)

For each player, E uses FACEIT ELO first, then that group's `manual_skill_override`, then the mean of other players' available FACEIT/manual ELO values in the same mix. Each source is recorded in the snapshot and named in the calculation panel. If the entire ten-player roster has no sourced ELO, use a neutral 1400 ELO seed (Artur's 2026-09-28 amendment) and show that source explicitly so generation still completes. A failed FACEIT form fetch stores no form samples, records the form as unavailable, and contributes F = 0. The existing engine, formulas, and defaults do not change. FACEIT's existing client retry on 429/5xx remains in effect (A4/Q2).

## D41. Five-minute server cache for Leetify display, Accepted (2026-10-06)
Amends D35. Leetify profile and match data is fetched by `/api/leetify/[steamId]` and may be reused in
Next's server HTTP cache for 300 seconds (`revalidate: 300`). It is never written to our database, used
as a balance input, or mixed into Mixer Rating. Profile tabs show Mix, FACEIT and Premier; the preview
shows only FACEIT matches from the last 30 days. A live `/v3/profile/matches` response checked on
2026-10-06 used `data_source = matchmaking` for Premier.

## D42. Visible-window rating averages and match navigation, Accepted (2026-10-07)

Owner requests a separate arithmetic mean beside the source's ranking, based only on ratings in
the displayed window: latest 20 rated Mix maps, latest 20 FACEIT/Premier matches, or the eight
visible FACEIT preview rows. Missing ratings are excluded, not replaced by zero; the label names
the metric and actual number of rated matches. This explicitly amends the project's previous
no-averages UI choice in D5: original per-match Leetify metrics retain their names and scales, and
the additional mean is calculated only for display, never persisted or used for balancing.

Date and map names link to the concrete match when its identity is available. External matches
link to their Leetify details; Mix history opens its stored map via `?match=<matches.id>`.
Unknown match identities remain
plain text. FACEIT ELO and level come directly from FACEIT; an unavailable lookup shows no value
rather than a potentially stale Leetify copy. A roster shortcut compares the signed-in member
with the clicked member, excluding the viewer's own row.

Owner refinement (2026-10-07): Mix map-history rows link only the evening title to the concrete
map; their date and map name are plain text. Applies to profiles and comparison history.

## D43. Source-specific profile summaries, Accepted (2026-10-07)

Artur requests Mix statistics only inside the Mix tab. Profile identity stays above the source
selector; one shared summary layout below it displays that source's ranking and visible-window
mean. Mix includes its record, overall Mixer Rating, ADR and K/D/A there. FACEIT and Premier retain
their own ranks and Leetify statistics. Expanded per-match count fields keep the supplied values
and remain display-only under D41; absent fields are hidden rather than inferred.

Owner refinement (2026-10-07): chart markers show immediate custom hover/focus details and have no
navigation. FACEIT/Premier rows expand from an arrow beside the linked date. Detail fields are
limited to total damage, ADR, MVPs, aces, headshot kills, enemies/teammates flashed and flash
assists. ADR is a separately named display calculation: supplied damage divided by supplied
positive rounds, rounded to one decimal; missing inputs omit it. This explicitly allows that
calculation without changing Leetify Rating, persistence or balancing.

## D44. Group Mix statistics expansion, Accepted (2026-10-07)

Artur approves the proposed full player leaderboard, map performance, teammate pairs and award
totals. Scope is the group's own stored played mixes, including explicitly marked archives;
ordinary external FACEIT/Premier history is excluded. A separate public statistics page keeps the
group lobby/member view compact. Period and archive filters are shareable, with visible sample
sizes and minimum-map ranking eligibility. Missing statistics are not fabricated. Mixer Rating
and ADR keep the existing round-weighted aggregation; awards reuse the capped per-evening
engine, and pair records refer to players actually observed on the same team. No balancing
formula or database schema change is authorized or required by this display feature.

## D45. Security audit hardening, Accepted (2026-11-07)

Artur asked for a full security audit and approved every fix. Changes:
- Dependencies: Next.js 16.4.5 and zod 4.6.6+ (published advisories); the image optimizer is off
  globally (`images.unoptimized`), so `/_next/image` is gone.
- Post-login redirects (`safeNext`) refuse whitespace and control characters and must resolve
  on-site: `/%09/evil.com` used to leave the site after a real Steam login.
- D23's "group admins can delete uploads" is implemented: `detach_demo_from_match` restores the
  map exactly as before the demo (`match_payloads.payload._restore`). Demo stats are computed from
  browser-sent events and feed Mixer Rating, so a wrong or forged demo must be undoable. Demos
  attached before this change can be removed only if they did not replace older stats.
- `/api/leetify/[steamId]` answers only for SteamIDs in `players` (no quota burning by enumeration).
- Every response sends `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`,
  `Permissions-Policy`. The full script CSP followed in D46.
- Session cookies carry `players.session_version`; logout bumps it, which signs the player out on
  every device and makes a copied cookie useless.
- The publishable key no longer reads `mix_participants.skill_snapshot` or
  `group_members.manual_skill_override` (column grants, like `players`/`groups`).
- A player may create at most 3 groups (DB trigger; site admins exempt).
- CI runs with a read-only `GITHUB_TOKEN`.

## D46. Second security audit hardening, Accepted (2026-12-22)

Artur asked for a second full audit and approved every fix. Changes:
- A FACEIT room or demo is unique **per group**, not across the database, so another group cannot
  block an import (`matches_source_per_group` trigger). The FACEIT webhook returns one mix per
  matching group to its own Discord lobby.
- A demo no longer replaces an official scoreboard (ten recorded ratings): recorded numbers and
  rating stay, the demo fills only what is missing. Without recorded ratings only a group admin may
  add a demo, because it would set them. This narrows D23. The balancing algorithm is unchanged;
  demos attached earlier keep the numbers they set until an admin removes them.
- Storage caps per group (DB): 10 active mixes, 20 new mixes a day, 30 maps per mix, 100 memberships
  (closed ones count), 30 demos a day. The Popflash archive import is exempt from the mix caps.
- A player can leave a group themselves (an admin can add anyone without asking). The membership is
  closed, not deleted, and closed memberships still cannot be reopened (M1-3).
- Fallback ELO shows to group admins only.
- The publishable key reads only what realtime needs: no results, stats, payloads, `balance_config`,
  `swap_log` or Discord ids.
- `safeNext` also refuses paths that collapse to `//host`.
- `proxy.ts` sends a full CSP with a per-request nonce. New inline scripts need that nonce, and new
  image, script or API hosts must be added in `lib/csp.ts`.
- `npm audit` is clean; the API spike workflow no longer receives Supabase keys.

## D47. Functional and UX audit fixes, Accepted (2026-12-22)

Artur asked for a functional and UX audit and approved every fix. Decisions worth keeping:
- **A manual map can be corrected.** A group admin may change the map name and score of a map that
  was typed in by hand and has no FACEIT or demo statistics (`correctManualResult`). Maps with
  statistics stay read-only: their score comes from the source. A Discord result notice that was
  already sent is not edited.
- **Result changes reach open pages through `mixes`.** `matches` is still not in the realtime
  publication. After statistics or scores change, the server rewrites the mix's own `played` status
  (`lib/mix/touch.ts`), which is an event every open mix page already listens to. No new policy
  or migration is needed.
- **FACEIT rooms started before the lineup lock are never preselected.** They stay in the list with a
  note, and rooms already saved for another mix are left out. One player's failing FACEIT history no
  longer fails the whole search.
- **One lobby list.** `components/mix/lobby-list.tsx` serves the open lobby, the balancing lobby
  and the showcase.

## D48. Answers to the audit's open questions, Accepted (2026-12-22)

- **Leetify preview window ends at the mix** (confirms D30, amends D35 outside `/demo`): the card shows
  the 30 days before the lineups were generated, or before the scheduled time. A mix without either
  yet, and `/demo`, use today.
- **A failed automatic return to the Discord lobby is not retried.** The group is told instead: a
  message in its text channel with the names, and a note for admins next to the voice buttons
  (`return_failed:<match>` in `mixes.discord_notices`).
- **A former member can be added again.** Adding the same Steam account reopens the membership, also
  for someone who left on their own. They always return as a plain member. Amends M1-3 and D46.
- **A FACEIT match that finishes while the mix is still in voting stays ignored** by the webhook.
