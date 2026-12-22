import { beforeEach, describe, expect, it, vi } from "vitest";

const ids = (team: string) => [1, 2, 3, 4, 5].map((n) => `${team}${n}`);
const faceit = vi.hoisted(() => ({
  getFaceitRoom: vi.fn(),
  getFaceitRoomStats: vi.fn(),
  getHistoryMatchIds: vi.fn(),
  getHubMatchIds: vi.fn(),
  getPlayerBySteamId: vi.fn(),
}));
const state = vi.hoisted(() => ({
  taken: [] as { faceit_match_id: string; group: string }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/external/faceit", () => faceit);
vi.mock("./queries", () => ({
  mixVariantPage: async () => ({
    participants: [...ids("a"), ...ids("b")].map((id) => ({
      playerId: id,
      steamId: id,
    })),
    variants: [
      {
        id: "variant",
        teamA: ids("a").map((steamId) => ({ steamId })),
        teamB: ids("b").map((steamId) => ({ steamId })),
      },
    ],
  }),
}));
vi.mock("@/lib/db/admin", () => ({
  adminDb: () => ({
    from: (table: string) => {
      let taken = state.taken;
      const result = () =>
        table === "players"
          ? [...ids("a"), ...ids("b")].map((id) => ({
              id,
              steam_id: id,
              faceit_player_id: `f-${id}`,
            }))
          : table === "matches"
            ? taken
            : [];
      const builder: Record<string, unknown> = {
        single: async () => ({
          data:
            table === "mixes"
              ? {
                  id: "mix",
                  group_id: "group",
                  status: "locked",
                  locked_at: "2026-12-16T20:00:00Z",
                  chosen_variant_id: "variant",
                  archive_source: null,
                }
              : { faceit_club_id: null },
          error: null,
        }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: result(), error: null }).then(resolve),
      };
      for (const name of ["select", "neq", "gt", "lt", "in", "order", "limit"])
        builder[name] = () => builder;
      builder.eq = (column: string, value: string) => {
        if (column === "mix.group_id")
          taken = taken.filter((row) => row.group === value);
        return builder;
      };
      return builder;
    },
  }),
}));

const { findMixFaceitCandidates } = await import("./faceit-service");
const roster = (team: string) => ({
  roster: ids(team).map((id) => ({ game_player_id: id })),
});

beforeEach(() => {
  state.taken = [];
  faceit.getHistoryMatchIds.mockReset().mockResolvedValue(["one", "two"]);
  faceit.getFaceitRoom.mockReset().mockImplementation(async (id: string) => ({
    match_id: id,
    started_at:
      Date.parse(id === "one" ? "2026-12-16T20:10Z" : "2026-12-16T21:10Z") /
      1000,
    status: "FINISHED",
    best_of: 1,
    teams: { faction1: roster("a"), faction2: roster("b") },
  }));
  faceit.getFaceitRoomStats
    .mockReset()
    .mockResolvedValue({ rounds: [{ round_stats: { Map: "de_nuke" } }] });
});

describe("findMixFaceitCandidates", () => {
  it("survives one player's failed history and one room's failed stats", async () => {
    faceit.getHistoryMatchIds.mockRejectedValueOnce(new Error("timeout"));
    faceit.getFaceitRoomStats.mockImplementation(async (id: string) => {
      if (id === "one") throw new Error("timeout");
      return { rounds: [{ round_stats: { Map: "de_nuke" } }] };
    });
    const found = await findMixFaceitCandidates("mix");
    expect(found.map((room) => [room.id, room.map])).toEqual([
      ["one", null],
      ["two", "de_nuke"],
    ]);
  });

  it("reports an outage instead of 'no matches' when every history fails", async () => {
    faceit.getHistoryMatchIds.mockRejectedValue(new Error("down"));
    await expect(findMixFaceitCandidates("mix")).rejects.toThrow("down");
  });

  it("does not offer a room already saved for another mix of the group", async () => {
    state.taken = [
      { faceit_match_id: "one", group: "group" },
      { faceit_match_id: "two", group: "other-group" },
    ];
    const found = await findMixFaceitCandidates("mix");
    expect(found.map((room) => room.id)).toEqual(["two"]);
  });
});
