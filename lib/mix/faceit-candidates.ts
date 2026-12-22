/** Pure FACEIT room selection for one locked mix evening (D27). */
export interface FaceitRoom {
  id: string;
  startedAt: string;
  status: string;
  competitionId: string | null;
  bestOf: number;
  faction1: string[];
  faction2: string[];
  map: string | null;
  score1: number | null;
  score2: number | null;
  roomUrl: string;
}

export interface FaceitCandidate extends FaceitRoom {
  coverage: number;
  /** Null means both orientations match equally well; admin must choose. */
  teamAIsFaction1: boolean | null;
  lineupMismatch: string[];
  /** Started before voting closed: possibly another mix's map, so never preselected. */
  startedBeforeLock: boolean;
}

/** Accept a FACEIT room link or its public match ID, never an arbitrary URL. */
export function faceitRoomId(input: string): string | null {
  const value = input.trim();
  if (/^1-[0-9a-f-]{36}$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (
      !["www.faceit.com", "faceit.com"].includes(url.hostname) ||
      url.protocol !== "https:"
    )
      return null;
    const id = /\/cs2\/room\/(1-[0-9a-f-]{36})\/?$/i.exec(url.pathname)?.[1];
    return id ?? null;
  } catch {
    return null;
  }
}

/**
 * Rooms may start before voting is closed (players start the room right away, auto-close waits an
 * hour after the last vote, or the admin closes it after the match), so the search starts this long
 * before the lock, but never before the previous mix's lock.
 */
export const PRE_LOCK_GRACE_MS = 4 * 60 * 60_000;

/** Earliest room start that can belong to a mix locked at `lockedAt`. */
export function faceitWindowStart(
  lockedAt: string,
  previousLockedAt?: string | null,
): number {
  const start = Date.parse(lockedAt) - PRE_LOCK_GRACE_MS;
  const previous = previousLockedAt ? Date.parse(previousLockedAt) : -Infinity;
  return Math.max(start, previous);
}

export function faceitCandidates(
  rooms: FaceitRoom[],
  options: {
    lockedAt: string;
    previousLockedAt?: string | null;
    nextLockedAt?: string | null;
    teamA: string[];
    teamB: string[];
  },
): FaceitCandidate[] {
  const teamA = new Set(options.teamA);
  const teamB = new Set(options.teamB);
  const roster = new Set([...teamA, ...teamB]);
  const start = faceitWindowStart(options.lockedAt, options.previousLockedAt);
  const end = options.nextLockedAt
    ? Date.parse(options.nextLockedAt)
    : Infinity;
  const seen = new Set<string>();
  const eligible = rooms
    .filter((room) => {
      const at = Date.parse(room.startedAt);
      if (!Number.isFinite(at) || at < start || at >= end) return false;
      if (room.status !== "FINISHED") return false;
      if (room.bestOf !== 1) return false;
      // No competition check: Club queue rooms carry the queue's own hub id, not the Club's (S5).
      return (
        new Set(
          [...room.faction1, ...room.faction2].filter((id) => roster.has(id)),
        ).size >= 8
      );
    })
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  // The six-hour evening is measured from the first room after the lock; an earlier room (perhaps
  // from another mix) must not shorten it.
  const locked = Date.parse(options.lockedAt);
  const starts = eligible.map((room) => Date.parse(room.startedAt));
  const first = starts.find((at) => at >= locked) ?? starts[0] ?? Infinity;
  return eligible.flatMap((room) => {
    if (
      Date.parse(room.startedAt) > first + 6 * 60 * 60_000 ||
      seen.has(room.id)
    )
      return [];
    seen.add(room.id);
    const normal =
      room.faction1.filter((id) => teamA.has(id)).length +
      room.faction2.filter((id) => teamB.has(id)).length;
    const flipped =
      room.faction1.filter((id) => teamB.has(id)).length +
      room.faction2.filter((id) => teamA.has(id)).length;
    const teamAIsFaction1 = normal === flipped ? null : normal > flipped;
    const expected1 =
      teamAIsFaction1 === null ? null : teamAIsFaction1 ? teamA : teamB;
    const expected2 =
      teamAIsFaction1 === null ? null : teamAIsFaction1 ? teamB : teamA;
    const lineupMismatch = [
      ...room.faction1.filter((id) => !expected1?.has(id)),
      ...room.faction2.filter((id) => !expected2?.has(id)),
      ...[...roster].filter(
        (id) => !room.faction1.includes(id) && !room.faction2.includes(id),
      ),
    ];
    return [
      {
        ...room,
        coverage: new Set(
          [...room.faction1, ...room.faction2].filter((id) => roster.has(id)),
        ).size,
        teamAIsFaction1,
        lineupMismatch,
        startedBeforeLock: Date.parse(room.startedAt) < locked,
      },
    ];
  });
}
