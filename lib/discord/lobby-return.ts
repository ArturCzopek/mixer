import "server-only";

import { adminDb } from "@/lib/db/admin";
import { returnFailedFlag } from "@/lib/mix/faceit-webhook";
import { postDiscordMessage } from "./api";
import { lobbyReturnFailedText } from "./messages";
import { claimMixFlag } from "./notify";
import { moveMixLineup } from "./voice";

/**
 * The automatic return after a map. It is tried once; when it fails, the group is told instead
 * (D48): a flag for the note on the mix page, which also works when Discord is down, and a message
 * in the group's text channel. Never throws.
 */
export async function returnLineupToLobby(
  mix: { id: string; group_id: string; chosen_variant_id: string },
  matchId: string,
  origin: string,
) {
  try {
    const result = await moveMixLineup(
      mix.group_id,
      mix.chosen_variant_id,
      "lobby",
    );
    console.info("FACEIT finish: lobby return", matchId, result);
    if (!result || (!("error" in result) && !result.failed.length)) return;

    const { data, error } = await adminDb()
      .from("mixes")
      .select("title, group:groups!mixes_group_id_fkey(slug, discord_settings)")
      .eq("id", mix.id)
      .single<{
        title: string;
        group: {
          slug: string;
          discord_settings: {
            lobby_channel_id?: string;
            notification_channel_id?: string;
          } | null;
        };
      }>();
    if (error) throw error;
    const settings = data.group.discord_settings;
    // Channels were never set up: this group does not use automatic moves.
    if (!settings?.lobby_channel_id) return;
    await claimMixFlag(mix.id, returnFailedFlag(matchId));
    if (!settings.notification_channel_id) return;
    const base = (process.env.APP_URL || origin).replace(/\/$/, "");
    await postDiscordMessage(
      settings.notification_channel_id,
      lobbyReturnFailedText({
        title: data.title,
        url: `${base}/g/${data.group.slug}/m/${mix.id}`,
        players: "error" in result ? [] : result.failed,
      }),
    );
  } catch (error) {
    console.error("FACEIT finish: lobby return", matchId, error);
  }
}
