import { z } from "zod";

/**
 * FACEIT App Studio webhook body. Only the fields we use; the payload shape for match events is
 * not in the public docs (S6), so everything past `event` is optional and checked against our data.
 */
const webhook = z.object({
  event: z.string(),
  payload: z
    .object({
      id: z.string().optional(),
      teams: z
        .array(
          z.object({
            roster: z
              .array(
                z.object({
                  id: z.string().optional(),
                  game_id: z.string().optional(),
                }),
              )
              .optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export interface FinishedMatch {
  matchId: string;
  /** FACEIT player ids and SteamID64s of everyone in the room. */
  players: Set<string>;
}

/** Returns the finished match, or null for any other event or an unusable body. */
export function finishedMatch(body: unknown): FinishedMatch | null {
  const parsed = webhook.safeParse(body);
  if (!parsed.success || parsed.data.event !== "match_status_finished")
    return null;
  const matchId = parsed.data.payload?.id;
  if (!matchId) return null;
  const players = new Set<string>();
  for (const team of parsed.data.payload?.teams ?? [])
    for (const player of team.roster ?? []) {
      if (player.id) players.add(player.id);
      if (player.game_id) players.add(player.game_id);
    }
  return { matchId, players };
}

/** Flags kept in `mixes.discord_notices`, one of each per FACEIT match. */
export const returnedFlag = (matchId: string) => `returned:${matchId}`;
export const returnFailedFlag = (matchId: string) => `return_failed:${matchId}`;

/** Did the latest automatic return to the Discord lobby fail? Flags are appended in order. */
export function lastLobbyReturnFailed(notices: string[]): boolean {
  const last = notices.findLast((flag) => flag.startsWith(returnedFlag("")));
  return (
    last !== undefined &&
    notices.includes(returnFailedFlag(last.slice(returnedFlag("").length)))
  );
}

export interface LineupMix {
  id: string;
  groupId: string;
  /** Each lineup player's identifiers: SteamID64 and FACEIT player id when known. */
  lineup: string[][];
}

/**
 * The mixes whose chosen lineup played this room: at least 8 of its 10 players are in the room
 * (a late swap or a stand-in must not block the return). No Club check: Club queue rooms carry the
 * queue's own hub id (S5). One mix per group: a group where several qualify is skipped, and another
 * group with the same players can never block this one (each has its own Discord server).
 */
export function mixesForMatch(
  match: FinishedMatch,
  mixes: LineupMix[],
): string[] {
  const hits = mixes.filter(
    (mix) =>
      mix.lineup.filter((ids) => ids.some((id) => match.players.has(id)))
        .length >= 8,
  );
  return hits
    .filter(
      (mix) => hits.filter((other) => other.groupId === mix.groupId).length < 2,
    )
    .map((mix) => mix.id);
}
