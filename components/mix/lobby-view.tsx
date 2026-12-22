"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n";
import { ActionBar, VButton, Well, Window } from "@/components/vgui";
import { DiscordMissing } from "./discord-missing";
import { LobbyList } from "./lobby-list";
import {
  addParticipant,
  createMix,
  joinMix,
  leaveMix,
  removeParticipant,
  setMixStatus,
  type MixActionError,
  type MixActionState,
} from "@/lib/mix/actions";
import type { MixLobby } from "@/lib/mix/queries";
import { warsawTime } from "@/lib/mix/time";
import { cn } from "@/lib/utils";

export function CreateMixForm({ groupId }: { groupId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(
    createMix.bind(null, groupId),
    undefined,
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="font-bold">{t.lobby.mixTitle}</span>
        <input
          name="title"
          required
          minLength={2}
          maxLength={60}
          autoComplete="off"
          className="sunk text-text focus:bg-row w-full px-1.5 py-2 text-[13px]"
        />
      </label>
      {state && "error" in state && (
        <Well role="alert" className="text-alert px-2 py-1.5 text-[11px]">
          {t.lobby.errors[state.error]}
        </Well>
      )}
      <VButton type="submit" primary disabled={pending}>
        {pending ? t.lobby.creating : t.lobby.create}
      </VButton>
    </form>
  );
}

export function MixLobbyView({
  groupSlug,
  groupName,
  mix,
  viewerId,
  isMember,
  canManage,
  candidates,
  unlinkedDiscordPlayers,
}: {
  groupSlug: string;
  groupName: string;
  mix: MixLobby;
  viewerId: string | null;
  isMember: boolean;
  canManage: boolean;
  candidates: { playerId: string; name: string }[];
  unlinkedDiscordPlayers: string[];
}) {
  const t = useT();
  const router = useRouter();
  const [feedback, setFeedback] = useState<MixActionError>();
  const [pending, startTransition] = useTransition();
  const [chosenPlayerId, setNewPlayerId] = useState(
    candidates[0]?.playerId ?? "",
  );
  // After an add the chosen player leaves `candidates` and the select shows the next one; send
  // what the select shows, not the stale id (which silently re-added the same player).
  const newPlayerId = candidates.some((c) => c.playerId === chosenPlayerId)
    ? chosenPlayerId
    : (candidates[0]?.playerId ?? "");
  const joinedIds = new Set(mix.participants.map((player) => player.playerId));
  const isJoined = viewerId !== null && joinedIds.has(viewerId);
  const open = mix.status === "open";
  const count = mix.participants.length;

  function run(action: () => Promise<MixActionState>) {
    startTransition(async () => {
      try {
        const result = await action();
        setFeedback(result && "error" in result ? result.error : undefined);
        if (result && ("ok" in result || result.error === "stale"))
          router.refresh();
      } catch {
        setFeedback("failed");
      }
    });
  }

  return (
    <main
      className={cn(
        "mx-auto w-full max-w-[460px] px-2 py-6",
        open && (isJoined || (isMember && count < 10)) && "pb-[76px]",
      )}
    >
      <p className="text-dim mb-2 text-xs">
        <Link href={`/g/${groupSlug}`}>{groupName}</Link>
        <span aria-hidden="true"> › </span>
        {t.lobby.lobby}
      </p>
      <Window title={mix.title} right={t.lobby.playersOf10(count)}>
        <Well
          aria-live="polite"
          className="text-dim mb-2 px-2 py-1.5 text-[11px]"
        >
          <span
            className={`mr-1.5 inline-block size-[7px] align-[1px] ${
              mix.status === "open" || mix.status === "voting"
                ? "bg-gold"
                : "bg-dim"
            }`}
          />
          {open && count >= 10
            ? t.lobby.statusFull
            : t.lobby.status[mix.status]}
        </Well>

        <DiscordMissing names={unlinkedDiscordPlayers} groupSlug={groupSlug} />

        <LobbyList
          players={mix.participants.map((participant) => ({
            steamId: participant.steamId,
            name: participant.displayName ?? participant.steamId,
            avatarUrl: participant.avatarUrl,
            joinedAt: warsawTime(participant.createdAt),
          }))}
          leetifyBefore={mix.scheduledAt ?? undefined}
          freeSlots={open ? Math.max(0, 10 - count) : 0}
          meSteamId={
            mix.participants.find((player) => player.playerId === viewerId)
              ?.steamId ?? null
          }
          pending={pending}
          onRemove={
            canManage && open
              ? (steamId) => {
                  const player = mix.participants.find(
                    (item) => item.steamId === steamId,
                  );
                  if (player)
                    run(() => removeParticipant(mix.id, player.playerId));
                }
              : undefined
          }
        />

        {feedback && (
          <Well
            role="alert"
            className="text-alert mb-2 px-2 py-1.5 text-[11px]"
          >
            {t.lobby.errors[feedback]}
          </Well>
        )}
        {pending && (
          <Well
            role="status"
            aria-live="polite"
            className="text-dim mb-2 px-2 py-1.5 text-[11px]"
          >
            {t.loading.working}
          </Well>
        )}

        {open && !isJoined && !isMember && (
          <Well className="text-dim mb-2 px-2 py-1.5 text-[11px]">
            {viewerId === null ? t.lobby.signInToJoin : t.lobby.membersOnly}
          </Well>
        )}

        {canManage && open && count < 10 && candidates.length > 0 && (
          <div className="border-hi mb-2 border-t pt-2">
            <label className="mb-2 flex flex-col gap-1">
              <span className="font-bold">{t.lobby.addPlayer}</span>
              <select
                value={newPlayerId}
                onChange={(event) => setNewPlayerId(event.target.value)}
                className="sunk text-text focus:bg-row w-full px-1.5 py-2 text-[13px]"
              >
                {candidates.map((player) => (
                  <option key={player.playerId} value={player.playerId}>
                    {player.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end">
              <VButton
                type="button"
                disabled={pending || !newPlayerId}
                onClick={() => run(() => addParticipant(mix.id, newPlayerId))}
              >
                {t.lobby.add}
              </VButton>
            </div>
          </div>
        )}

        {canManage && (
          <div className="border-hi flex flex-wrap justify-end gap-2 border-t pt-2">
            {open && count === 10 && (
              <VButton
                type="button"
                primary
                disabled={pending}
                onClick={() =>
                  run(() => setMixStatus(mix.id, "open", "balancing"))
                }
              >
                {t.lobby.startBalancing}
              </VButton>
            )}
            {mix.status === "balancing" && (
              <VButton
                type="button"
                disabled={pending}
                onClick={() =>
                  run(() => setMixStatus(mix.id, "balancing", "open"))
                }
              >
                {t.lobby.reopen}
              </VButton>
            )}
            {(open || mix.status === "balancing") && (
              <VButton
                danger
                type="button"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(t.lobby.cancelConfirm))
                    run(() =>
                      setMixStatus(
                        mix.id,
                        mix.status as "open" | "balancing",
                        "cancelled",
                      ),
                    );
                }}
              >
                {t.lobby.cancel}
              </VButton>
            )}
          </div>
        )}
      </Window>
      <p className="text-dim mt-2 text-[11px]">{t.lobby.joinOrderNote}</p>
      {/* Join and Leave sit in the fixed bottom bar: one thumb, no scrolling past ten slots. */}
      {open && isMember && !isJoined && count < 10 && (
        <ActionBar>
          <VButton
            type="button"
            primary
            className="flex-1"
            disabled={pending}
            onClick={() => run(() => joinMix(mix.id))}
          >
            {t.lobby.join}
          </VButton>
        </ActionBar>
      )}
      {open && isJoined && (
        <ActionBar>
          <VButton
            type="button"
            className="flex-1"
            disabled={pending}
            onClick={() => {
              if (window.confirm(t.lobby.leaveConfirm))
                run(() => leaveMix(mix.id));
            }}
          >
            {t.lobby.leave}
          </VButton>
        </ActionBar>
      )}
    </main>
  );
}
