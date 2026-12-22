import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  move: vi.fn(),
  claim: vi.fn(),
  post: vi.fn(),
  settings: {} as Record<string, string>,
}));
vi.mock("server-only", () => ({}));
vi.mock("./voice", () => ({ moveMixLineup: mocks.move }));
vi.mock("./notify", () => ({ claimMixFlag: mocks.claim }));
vi.mock("./api", () => ({ postDiscordMessage: mocks.post }));
vi.mock("@/lib/db/admin", () => ({
  adminDb: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              title: "Friday",
              group: { slug: "crew", discord_settings: mocks.settings },
            },
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

const { returnLineupToLobby } = await import("./lobby-return");
const mix = { id: "mix", group_id: "group", chosen_variant_id: "variant" };
const run = () => returnLineupToLobby(mix, "room", "https://mixer.test");
const moved = { moved: ["a"], notConnected: ["b"], unlinked: [], failed: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_URL", "");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.settings = { lobby_channel_id: "1", notification_channel_id: "2" };
});

describe("returnLineupToLobby", () => {
  it("says nothing when the return worked", async () => {
    mocks.move.mockResolvedValue(moved);
    await run();
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("names the players it could not move, once and without a retry", async () => {
    mocks.move.mockResolvedValue({ ...moved, failed: ["czopo"] });
    await run();
    expect(mocks.move).toHaveBeenCalledTimes(1);
    expect(mocks.claim).toHaveBeenCalledWith("mix", "return_failed:room");
    const [channel, text] = mocks.post.mock.calls[0];
    expect(channel).toBe("2");
    expect(text).toContain("czopo");
    expect(text).toContain("https://mixer.test/g/crew/m/mix");
  });

  it("keeps the note for the mix page when Discord itself is down", async () => {
    mocks.move.mockResolvedValue({ error: "failed" });
    mocks.post.mockRejectedValue(new Error("down"));
    await expect(run()).resolves.toBeUndefined();
    expect(mocks.claim).toHaveBeenCalledTimes(1);
  });

  it("stays quiet for a group that never set up its channels", async () => {
    mocks.settings = {};
    mocks.move.mockResolvedValue({ error: "channels" });
    await run();
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
