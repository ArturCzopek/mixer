"use client";

import Image from "next/image";
import { useState } from "react";
import { useT } from "@/components/i18n";
import { ListHead, VButton, Well } from "@/components/vgui";
import { LeetifyPreviewCard } from "@/components/leetify/preview-card";
import { cn } from "@/lib/utils";

export interface LobbyPlayer {
  steamId: string;
  name: string;
  avatarUrl: string | null;
  /** Local HH:MM of the sign-up. */
  joinedAt?: string;
}

/**
 * The one sign-up list (D28 join order): open lobby, balancing and the showcase all render it, so
 * the list never changes shape when sign-ups close. A tap opens the player's Leetify card.
 */
export function LobbyList({
  players,
  freeSlots,
  meSteamId,
  pending = false,
  onRemove,
  leetifyBefore,
}: {
  players: LobbyPlayer[];
  freeSlots: number;
  meSteamId: string | null;
  pending?: boolean;
  /** Admin only; the viewer leaves with their own button instead. */
  onRemove?: (steamId: string) => void;
  /** The mix time, when known: Leetify matches end there. */
  leetifyBefore?: string;
}) {
  const t = useT();
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focused = players.find((player) => player.steamId === focusedId);
  return (
    <>
      <Well className="mb-2 overflow-hidden">
        <ListHead>
          <span className="flex-1">{t.lobby.players}</span>
          <span>{t.lobby.joinOrder}</span>
        </ListHead>
        {players.map((player, index) => {
          const isMe = player.steamId === meSteamId;
          const on = player.steamId === focusedId;
          return (
            <div
              key={player.steamId}
              className={cn(
                "border-row flex min-w-0 items-center gap-2 border-b px-1.5 py-1.5 last:border-b-0",
                on && "bg-hover",
              )}
            >
              {player.avatarUrl ? (
                <Image
                  src={player.avatarUrl}
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                  className="border-lo size-5 shrink-0 border"
                />
              ) : (
                <span className="border-lo bg-row size-5 shrink-0 border" />
              )}
              <button
                type="button"
                aria-pressed={on}
                title={t.leetify.previewTitle(player.name, !!leetifyBefore)}
                onClick={() => setFocusedId(player.steamId)}
                className={cn(
                  "focus-visible:outline-gold min-h-6 min-w-0 flex-1 truncate text-left text-[13px] hover:text-white focus-visible:outline-1",
                  on ? "font-bold text-white" : "text-text",
                )}
              >
                {player.name}
                {isMe && (
                  <b className={cn("ml-1.5", on ? "text-white" : "text-gold")}>
                    {t.tally.you}
                  </b>
                )}
              </button>
              <span
                className={cn(
                  "shrink-0 text-[11px] tabular-nums",
                  on ? "text-text" : "text-dim",
                )}
              >
                {t.lobby.joined(index + 1)}
                {player.joinedAt && ` · ${player.joinedAt}`}
              </span>
              {onRemove && !isMe && (
                <VButton
                  type="button"
                  disabled={pending}
                  onClick={() => onRemove(player.steamId)}
                  aria-label={t.lobby.removePlayer(player.name)}
                  className="shrink-0 px-2 py-1.5 text-[11px]"
                >
                  {t.lobby.remove}
                </VButton>
              )}
            </div>
          );
        })}
        {players.length === 0 && freeSlots === 0 && (
          <p className="text-dim px-1.5 py-2 text-[11px]">
            {t.lobby.noPlayers}
          </p>
        )}
        {Array.from({ length: freeSlots }, (_, index) => (
          <div
            key={`slot-${players.length + index + 1}`}
            className="border-hi text-dim mx-1.5 my-1 flex min-h-9 items-center border border-dashed px-1.5 text-[11px] last:mb-1.5"
          >
            {t.lobby.freeSlot(players.length + index + 1)}
          </div>
        ))}
      </Well>
      {focused && (
        <LeetifyPreviewCard
          key={focused.steamId}
          player={{ steamId: focused.steamId, name: focused.name }}
          before={leetifyBefore}
        />
      )}
    </>
  );
}
