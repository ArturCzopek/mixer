import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { matchAwards, type AwardStat } from "@/lib/awards";
import { adminDb } from "@/lib/db/admin";
import { lastLobbyReturnFailed } from "@/lib/mix/faceit-webhook";
import { demoAwardFields, normalizeStoredDemo } from "@/lib/demo/view";
import { LobbyRealtime } from "@/components/mix/lobby-realtime";
import { MixLobbyView } from "@/components/mix/lobby-view";
import { MixView } from "@/components/mix/mix-view";
import { mixNumber } from "@/lib/mix/number";
import { hasGroupRole } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/server";
import { notifyMixLater } from "@/lib/discord/notify";
import { groupBySlug } from "@/lib/groups/queries";
import { groupMixes, mixLobby, mixVariantPage } from "@/lib/mix/queries";
import { mixVariantViewData } from "@/lib/mix/view";

export async function generateMetadata({
  params,
}: PageProps<"/g/[slug]/m/[mixId]">): Promise<Metadata> {
  const { slug, mixId } = await params;
  if (!z.uuid().safeParse(mixId).success) return { title: "Mix · mixer" };
  const [group, mix] = await Promise.all([groupBySlug(slug), mixLobby(mixId)]);
  return {
    title:
      group && mix?.groupId === group.id
        ? `${mix.title} · ${group.name} · mixer`
        : "Mix · mixer",
  };
}

function withinHours(iso: string, hours: number) {
  return Date.now() - Date.parse(iso) < hours * 3600_000;
}

/** Public lobby. The server decides who can see each action; every action checks again. */
export default async function MixLobbyPage({
  params,
  searchParams,
}: PageProps<"/g/[slug]/m/[mixId]">) {
  const { slug, mixId } = await params;
  const { match } = await searchParams;
  const requestedMatchId = typeof match === "string" ? match : "";
  if (!z.uuid().safeParse(mixId).success) notFound();

  const [group, mix, session] = await Promise.all([
    groupBySlug(slug),
    mixLobby(mixId),
    getSession(),
  ]);
  if (!group || !mix || mix.groupId !== group.id) notFound();
  // Votes can also close in pg_cron, where no app code runs; the first view after that posts.
  if (mix.status === "locked" && group.discordGuildId)
    notifyMixLater(mix.id, "locked");
  const unlinkedDiscordPlayers =
    group.discordGuildId && mix.status !== "played"
      ? mix.participants
          .filter((participant) => !participant.discordLinked)
          .map((participant) => participant.displayName ?? participant.steamId)
      : [];

  const membership = group.members.find(
    (member) => member.playerId === session?.playerId,
  );
  const canManage = hasGroupRole(
    membership ? { role: membership.role, leftAt: null } : null,
    "admin",
    session?.isSiteAdmin ?? false,
  );

  if (
    mix.status === "balancing" ||
    mix.status === "voting" ||
    mix.status === "locked" ||
    mix.status === "played"
  ) {
    const page = await mixVariantPage(mix.id, canManage);
    if (!page) notFound();
    const mixes = await groupMixes(group.id);
    const number = mixNumber(mixes, mix.id);
    const data = mixVariantViewData(page, {
      number,
      meSteamId:
        mix.participants.find(
          (participant) => participant.playerId === session?.playerId,
        )?.steamId ?? null,
      viewerIsAdmin: canManage,
      groupMembers: group.members,
    });
    data.faceitClubUrl = group.faceitClubUrl;
    data.viewerCanAttachDemo = membership !== undefined || canManage;
    data.unlinkedDiscordPlayers = unlinkedDiscordPlayers;
    // Voice controls only until the evening is over, not on old or archived mixes.
    data.discordGuildConnected =
      !!group.discordGuildId &&
      (mix.status === "locked" ||
        (!data.archiveSource &&
          withinHours(data.matchStartedAt ?? data.mixAt, 12)));
    if (canManage && data.discordGuildConnected) {
      const { data: row, error } = await adminDb()
        .from("mixes")
        .select("discord_notices")
        .eq("id", mix.id)
        .single();
      if (error) throw new Error(`Mix notices: ${error.message}`);
      data.lobbyReturnFailed = lastLobbyReturnFailed(row.discord_notices);
    }
    let initialPick = 0;
    if (mix.status === "played") {
      const { data: maps, error } = await adminDb()
        .from("matches")
        .select(
          "id, map_number, map_name, score_a, score_b, source, stats_origin, faceit_match_id, faceit_demo_url",
        )
        .eq("mix_id", mix.id)
        .order("map_number", { ascending: true });
      if (error) throw new Error(`Mix results: ${error.message}`);
      initialPick =
        (maps ?? []).findIndex((map) => map.id === requestedMatchId) + 1;
      const matchIds = (maps ?? []).map((map) => map.id);
      const { data: storedStats, error: statsError } = matchIds.length
        ? await adminDb()
            .from("match_player_stats")
            .select(
              "match_id, player_id, team, kills, deaths, assists, adr, rounds, rating, hs_kills, kast_rounds, first_kills, entry_attempts, entry_wins, clutch_attempts, flashes_thrown, flashes_successful, sniper_kills, mvps, clutch_wins, utility_damage, enemies_flashed, multi_4k, multi_5k, raw",
            )
            .in("match_id", matchIds)
        : { data: [], error: null };
      if (statsError) throw new Error(`Mix stats: ${statsError.message}`);
      const demoIds = (maps ?? [])
        .filter((map) => map.stats_origin === "demo")
        .map((map) => map.id);
      const { data: payloads, error: payloadError } = demoIds.length
        ? await adminDb()
            .from("match_payloads")
            .select("match_id, payload")
            .in("match_id", demoIds)
        : { data: [], error: null };
      if (payloadError) throw new Error(`Mix demo: ${payloadError.message}`);
      const payloadByMatch = new Map(
        (payloads ?? []).map((row) => [row.match_id, row.payload]),
      );
      const steamIds = new Map(
        page.participants.map((player) => [player.playerId, player.steamId]),
      );
      const mapsById = new Map((maps ?? []).map((map) => [map.id, map]));
      data.result = {
        maps: (maps ?? []).map((map) => {
          const observed = (storedStats ?? []).filter(
            (stat) => stat.match_id === map.id,
          );
          const teams = { A: [] as string[], B: [] as string[] };
          if (observed.length === 10) {
            for (const stat of observed) {
              const steamId = steamIds.get(stat.player_id);
              if (steamId && (stat.team === "A" || stat.team === "B"))
                teams[stat.team as "A" | "B"].push(steamId);
            }
          } else {
            const chosen = data.variants.find(
              (variant) => variant.number === data.chosenVariantNumber,
            );
            teams.A.push(...(chosen?.teamA ?? []));
            teams.B.push(...(chosen?.teamB ?? []));
          }
          const teamsBySteam = new Map<string, "A" | "B">([
            ...teams.A.map((steamId) => [steamId, "A"] as const),
            ...teams.B.map((steamId) => [steamId, "B"] as const),
          ]);
          const demo =
            map.stats_origin === "demo"
              ? normalizeStoredDemo(payloadByMatch.get(map.id), teamsBySteam)
              : null;
          const demoStats = new Map(
            demo?.stats.map((stat) => [stat.steamid, stat]),
          );
          return {
            id: map.id,
            editable:
              map.source === "manual" &&
              map.stats_origin === null &&
              !data.archiveSource,
            mapName: map.map_name,
            teams,
            demo,
            map: map.map_name
              ? `${map.map_number}. ${map.map_name}`
              : `#${map.map_number}`,
            a: map.score_a,
            b: map.score_b,
            roomUrl: map.faceit_match_id
              ? `https://www.faceit.com/en/cs2/room/${encodeURIComponent(map.faceit_match_id)}`
              : null,
            demoUrl: map.faceit_demo_url,
            statsOrigin: map.stats_origin,
            lines: observed.flatMap((stat) => {
              const steamId = steamIds.get(stat.player_id);
              if (
                !steamId ||
                !["A", "B"].includes(stat.team) ||
                stat.kills === null ||
                stat.deaths === null ||
                stat.assists === null ||
                stat.adr === null ||
                stat.rounds === null ||
                stat.rating === null
              )
                return [];
              return [
                {
                  steamId,
                  team: stat.team as "A" | "B",
                  k: stat.kills,
                  d: stat.deaths,
                  a: stat.assists,
                  adr: Number(stat.adr),
                  rounds: stat.rounds,
                  rating: Number(stat.rating),
                  kast:
                    stat.kast_rounds === null || stat.rounds <= 0
                      ? null
                      : (100 * stat.kast_rounds) / stat.rounds,
                  demo: demoStats.get(steamId) ?? null,
                },
              ];
            }),
          };
        }),
        source: maps?.every((map) => map.stats_origin === "demo")
          ? "demo"
          : maps?.some((map) => map.stats_origin === "demo")
            ? "mixed"
            : maps?.every((map) => map.stats_origin === "popflash")
              ? "popflash"
              : maps?.every((map) => map.source === "manual")
                ? "manual"
                : maps?.every((map) => map.source === "faceit")
                  ? "faceit"
                  : "mixed",
        awards: matchAwards(
          (storedStats ?? []).flatMap((stat): AwardStat[] => {
            const steamId = steamIds.get(stat.player_id);
            const map = mapsById.get(stat.match_id);
            return steamId
              ? [
                  {
                    steamId,
                    rounds: stat.rounds,
                    kills: stat.kills,
                    headshotKills: stat.hs_kills,
                    matchId: map?.id,
                    team:
                      stat.team === "A" || stat.team === "B"
                        ? stat.team
                        : undefined,
                    scoreA: map?.score_a,
                    scoreB: map?.score_b,
                    deaths: stat.deaths,
                    assists: stat.assists,
                    adr: stat.adr === null ? null : Number(stat.adr),
                    firstKills: stat.first_kills,
                    entryAttempts: stat.entry_attempts,
                    entryWins: stat.entry_wins,
                    clutchAttempts: stat.clutch_attempts,
                    flashesThrown: stat.flashes_thrown,
                    flashesSuccessful: stat.flashes_successful,
                    sniperKills: stat.sniper_kills,
                    mvps: stat.mvps,
                    clutchWins: stat.clutch_wins,
                    utilityDamage: stat.utility_damage,
                    enemiesFlashed: stat.enemies_flashed,
                    multi4: stat.multi_4k,
                    multi5: stat.multi_5k,
                    ...demoAwardFields(stat.raw),
                  },
                ]
              : [];
          }),
          page.participants.map((player) => player.steamId),
        ),
      };
    }

    return (
      <>
        <LobbyRealtime mixId={mix.id} />
        <MixView
          key={requestedMatchId}
          state={mix.status}
          data={data}
          groupSlug={group.slug}
          initialPick={initialPick}
        />
      </>
    );
  }

  const joined = new Set(
    mix.participants.map((participant) => participant.playerId),
  );

  return (
    <>
      <LobbyRealtime mixId={mix.id} />
      <MixLobbyView
        groupSlug={group.slug}
        groupName={group.name}
        mix={mix}
        viewerId={session?.playerId ?? null}
        isMember={membership !== undefined}
        canManage={canManage}
        candidates={group.members
          .filter((member) => !joined.has(member.playerId))
          .map((member) => ({
            playerId: member.playerId,
            name: member.displayName ?? member.steamId,
          }))}
        unlinkedDiscordPlayers={unlinkedDiscordPlayers}
      />
    </>
  );
}
