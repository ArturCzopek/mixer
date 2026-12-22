import "server-only";

import { adminDb } from "@/lib/db/admin";
import {
  getFaceitRoom,
  getFaceitRoomStats,
  getHistoryMatchIds,
  getHubMatchIds,
  getPlayerBySteamId,
} from "@/lib/external/faceit";
import {
  faceitCandidates,
  type FaceitCandidate,
  type FaceitRoom,
  faceitWindowStart,
} from "./faceit-candidates";
import { faceitImportMap } from "./faceit-import";
import { mixVariantPage } from "./queries";

const ROOM_FETCH_CONCURRENCY = 5;

/** Find plausible rooms. The admin still confirms every import. */
export async function findMixFaceitCandidates(
  mixId: string,
  extraIds: string[] = [],
): Promise<FaceitCandidate[]> {
  const { data: mix, error: mixError } = await adminDb()
    .from("mixes")
    .select(
      "id, group_id, status, locked_at, chosen_variant_id, archive_source",
    )
    .eq("id", mixId)
    .single();
  if (mixError) throw mixError;
  if (
    (mix.status !== "locked" &&
      !(mix.status === "played" && !mix.archive_source)) ||
    !mix.locked_at ||
    !mix.chosen_variant_id
  )
    throw new Error("Mix cannot import FACEIT results");
  const page = await mixVariantPage(mixId, false);
  const chosen = page?.variants.find(
    (variant) => variant.id === mix.chosen_variant_id,
  );
  if (!page || !chosen) throw new Error("Chosen lineup is missing");
  const [
    { data: group, error: groupError },
    { data: nextMix, error: nextError },
    { data: previousMix, error: previousError },
    { data: players, error: playerError },
  ] = await Promise.all([
    adminDb()
      .from("groups")
      .select("faceit_club_id")
      .eq("id", mix.group_id)
      .single(),
    adminDb()
      .from("mixes")
      .select("locked_at")
      .eq("group_id", mix.group_id)
      .gt("locked_at", mix.locked_at)
      .order("locked_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    adminDb()
      .from("mixes")
      .select("locked_at")
      .eq("group_id", mix.group_id)
      .lt("locked_at", mix.locked_at)
      .order("locked_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    adminDb()
      .from("players")
      .select("id, steam_id, faceit_player_id")
      .in(
        "id",
        page.participants.map((participant) => participant.playerId),
      ),
  ]);
  if (groupError) throw groupError;
  if (nextError) throw nextError;
  if (previousError) throw previousError;
  if (playerError) throw playerError;
  const from = new Date(
    faceitWindowStart(mix.locked_at, previousMix?.locked_at),
  );
  const to = nextMix?.locked_at ? new Date(nextMix.locked_at) : new Date();
  let clubIds: string[] = [];
  if (group.faceit_club_id) {
    try {
      clubIds = await getHubMatchIds(group.faceit_club_id, from, to);
    } catch {
      /* Private or unavailable Club listing: use player histories. */
    }
  }
  // Always read player histories too: Club queue rooms may be listed under the queue, not the Club.
  // Ten players share the same rooms, so one player's failed history costs nothing.
  const histories = await Promise.allSettled(
    (players ?? []).map(async (player) => {
      const id =
        player.faceit_player_id ??
        (await getPlayerBySteamId(player.steam_id))?.playerId;
      return id ? getHistoryMatchIds(id, from, to) : [];
    }),
  );
  const historyIds = histories.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [],
  );
  // Nothing answered at all is an outage, not "no matches found".
  const outage = histories.find((result) => result.status === "rejected");
  if (
    outage &&
    !clubIds.length &&
    !extraIds.length &&
    histories.every((result) => result.status === "rejected")
  )
    throw outage.reason;
  const ids = [...new Set([...clubIds, ...historyIds, ...extraIds])];
  // Fetch rooms a few at a time and skip any that fail: one broken room must not hide the rest,
  // and a long history must not run past the function timeout one request at a time.
  const rooms: FaceitRoom[] = [];
  for (let i = 0; i < ids.length; i += ROOM_FETCH_CONCURRENCY) {
    const batch = await Promise.allSettled(
      ids.slice(i, i + ROOM_FETCH_CONCURRENCY).map((id) => getFaceitRoom(id)),
    );
    for (const result of batch) {
      if (result.status !== "fulfilled") continue;
      const room = result.value;
      rooms.push({
        id: room.match_id,
        startedAt: new Date(room.started_at * 1000).toISOString(),
        status: room.status,
        competitionId: room.competition_id ?? null,
        bestOf: room.best_of,
        faction1: room.teams.faction1.roster.flatMap((player) =>
          player.game_player_id ? [player.game_player_id] : [],
        ),
        faction2: room.teams.faction2.roster.flatMap((player) =>
          player.game_player_id ? [player.game_player_id] : [],
        ),
        map: null,
        score1: room.results?.score?.faction1 ?? null,
        score2: room.results?.score?.faction2 ?? null,
        roomUrl: `https://www.faceit.com/en/cs2/room/${encodeURIComponent(room.match_id)}`,
      });
    }
  }
  const found = faceitCandidates(rooms, {
    lockedAt: mix.locked_at,
    previousLockedAt: previousMix?.locked_at,
    nextLockedAt: nextMix?.locked_at,
    teamA: chosen.teamA.map((player) => player.steamId),
    teamB: chosen.teamB.map((player) => player.steamId),
  });
  if (!found.length) return found;
  // Two mixes in one evening: a room already saved as the other mix's map is not on offer. Another
  // group may have saved the same room; that does not count (one room per group, D46).
  const { data: taken, error: takenError } = await adminDb()
    .from("matches")
    .select("faceit_match_id, mix:mixes!matches_mix_id_fkey!inner(group_id)")
    .eq("mix.group_id", mix.group_id)
    .neq("mix_id", mixId)
    .in(
      "faceit_match_id",
      found.map((candidate) => candidate.id),
    );
  if (takenError) throw takenError;
  const takenIds = new Set((taken ?? []).map((row) => row.faceit_match_id));
  const candidates = found.filter((candidate) => !takenIds.has(candidate.id));
  // The map name is a label here; without it the room is still importable, so a failure is shown
  // as an unknown map.
  await Promise.all(
    candidates.map(async (candidate) => {
      const stats = await getFaceitRoomStats(candidate.id).catch(() => null);
      const map = stats?.rounds[0]?.round_stats.Map;
      candidate.map = typeof map === "string" ? map : null;
    }),
  );
  return candidates;
}

/** Re-fetch confirmed rooms and derive only our own players' per-map numbers. */
export async function faceitImportPlan(
  mixId: string,
  ids: string[],
  extraIds: string[] = [],
) {
  const candidates = await findMixFaceitCandidates(mixId, extraIds);
  const selected = ids.map((id) =>
    candidates.find((candidate) => candidate.id === id),
  );
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    selected.some(
      (candidate) => !candidate || candidate.teamAIsFaction1 === null,
    )
  )
    throw new Error(
      "Selected FACEIT rooms are missing or have ambiguous teams",
    );
  const page = await mixVariantPage(mixId, false);
  if (!page) throw new Error("Mix is missing");
  const playerIds = new Map(
    page.participants.map((player) => [player.steamId, player.playerId]),
  );
  const maps = [];
  for (const candidate of selected as FaceitCandidate[]) {
    const [room, response] = await Promise.all([
      getFaceitRoom(candidate.id),
      getFaceitRoomStats(candidate.id),
    ]);
    maps.push(faceitImportMap(candidate, room, response, playerIds));
  }
  return maps.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}
