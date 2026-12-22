"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/i18n";
import { Badge, Well, Window } from "@/components/vgui";
import type { LeetifyMatch } from "@/lib/external/leetify";
import {
  averageLeetifyRating,
  LeetifyAttribution,
  LeetifyMatchTable,
} from "./match-table";

type Preview = { privacyMode: boolean; matches: LeetifyMatch[] };

export function LeetifyPreviewCard({
  player,
  before,
}: {
  player: { steamId: string; name: string };
  /** The mix time: the 30-day window ends there (D30), not today. Unset = now. */
  before?: string;
}) {
  const t = useT();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  // 404 = the player has no Leetify account: an empty state, not an outage.
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view: "preview" });
    if (before) query.set("to", new Date(before).toISOString());
    fetch(`/api/leetify/${encodeURIComponent(player.steamId)}?${query}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) {
          setMissing(true);
          return null;
        }
        if (!response.ok) throw new Error("Leetify request failed");
        return (await response.json()) as Preview;
      })
      .then((body) => body && setPreview(body))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [player.steamId, before]);

  const pending = preview === null && !failed && !missing;
  const matches = preview?.matches ?? [];
  const shownMatches = matches.slice(0, 8);
  const ratingAverage = averageLeetifyRating(shownMatches, shownMatches.length);
  const wins = matches.filter(
    (match) => match.score[0] > match.score[1],
  ).length;
  const losses = matches.filter(
    (match) => match.score[0] < match.score[1],
  ).length;
  const draws = matches.length - wins - losses;
  const message = pending
    ? t.loading.leetify
    : missing
      ? t.leetify.noProfile(player.name)
      : failed
        ? t.leetify.notAnswering(player.name)
        : preview?.privacyMode
          ? t.leetify.privateProfile
          : matches.length === 0
            ? before
              ? t.leetify.noFaceitBeforeMix
              : t.leetify.noRecentFaceit
            : t.leetify.wl(wins, losses, draws);

  return (
    <Window
      level={2}
      title={t.leetify.previewTitle(player.name, !!before)}
      className="mt-2.5"
    >
      <Well
        role="status"
        aria-live="polite"
        aria-busy={pending}
        className="text-dim mb-1.5 flex min-h-[38px] flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 text-[11px]"
      >
        <Badge>{matches.length}</Badge>
        <span className="min-w-0">{message}</span>
        {ratingAverage && (
          <span className="text-text min-w-0 break-words">
            {t.leetify.averageRating(t.profile.faceitTab, ratingAverage.count)}:{" "}
            <b className="tabular-nums">{ratingAverage.value.toFixed(2)}</b>
          </span>
        )}
      </Well>
      <LeetifyMatchTable matches={matches} fixedRows={8} loading={pending} />
      <LeetifyAttribution />
    </Window>
  );
}
