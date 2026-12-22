"use client";

// Mix page in the VGUI world. Renders plain `MixViewData` built on the server: the showcase and
// stored mix variants share the same presentation components.

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { DiscordMissing } from "./discord-missing";
import { DiscordVoice } from "./discord-voice";
import { LobbyList } from "./lobby-list";
import { LeetifyPreviewCard } from "@/components/leetify/preview-card";
import { resultQuip } from "@/lib/mix/result-quip";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink, Lock } from "lucide-react";
import { DemoAttachment } from "@/components/demo/demo-attachment";
import { DemoDetach } from "@/components/demo/demo-detach";
import { DemoRoundStrip } from "@/components/demo/round-strip";
import { DemoPlayerDetails } from "@/components/demo/player-details";
import type { DemoStoredData } from "@/lib/demo/payload";
import {
  ActionBar,
  Badge,
  ListHead,
  Sheet,
  SkillBar,
  Tabs,
  tabIds,
  VButton,
  Well,
  Window,
} from "@/components/vgui";
import type { SkillBreakdown } from "@/lib/balance";
import {
  mapResultSummary,
  totals,
  type MixViewData,
  type ViewLine,
  type ViewPlayer,
  type ViewVariant,
} from "@/lib/mix/view";
import { votingOutcome } from "@/lib/mix/voting";
import { useLang, useT } from "@/components/i18n";
import type { Dict } from "@/lib/i18n/dict";
import {
  faceitRoomId,
  type FaceitCandidate,
} from "@/lib/mix/faceit-candidates";
import { cn } from "@/lib/utils";
import {
  approveMixVariants,
  castMixVote,
  castProxyMixVote,
  closeMixVoting,
  correctManualResult,
  findFaceitMatches,
  generateMixVariants,
  importFaceitMatches,
  reopenMixVoting,
  recordManualResults,
  rerollMixVariants,
  setMixStatus,
  startMixMatch,
  swapMixParticipant,
  type MixActionState,
} from "@/lib/mix/actions";

export type MixState = "lobby" | "balancing" | "voting" | "locked" | "played";

type Player = ViewPlayer;
type Line = Omit<ViewLine, "steamId"> & { player: Player };
type MapResult = {
  id?: string;
  editable?: boolean;
  map: string;
  mapName?: string | null;
  a: number;
  b: number;
  lines: Line[];
  teams?: { A: string[]; B: string[] };
  demo?: DemoStoredData | null;
  roomUrl?: string | null;
  demoUrl?: string | null;
  statsOrigin?: string | null;
};
type Variant = Omit<ViewVariant, "teamA" | "teamB"> & {
  teamA: Player[];
  teamB: Player[];
};

/** The view data with ids resolved to players, plus the helpers every panel uses. */
function resolve(data: MixViewData, groupSlug?: string) {
  const byId = new Map(data.players.map((p) => [p.steamId, p]));
  const player = (id: string) => byId.get(id)!;
  const team = (ids: string[]) => ids.map(player);
  const explain = (p: Player): SkillBreakdown => data.breakdowns[p.steamId];
  const skill = (p: Player) => explain(p).S;
  const joinIndex = new Map(data.participants.map((x, i) => [x.steamId, i]));
  const lines = (ls: ViewLine[]): Line[] =>
    ls.map(({ steamId, ...l }) => ({ ...l, player: player(steamId) }));
  const calculatedOutcome = data.variants.length
    ? votingOutcome(data.variants, data.mix.id)
    : { winner: 0, tied: [] };
  const outcome = {
    winner: data.chosenVariantNumber ?? calculatedOutcome.winner,
    tied: data.votingTied ?? calculatedOutcome.tied,
  };
  const winnerData = data.variants.find((v) => v.number === outcome.winner);
  const winner: Variant | null = winnerData
    ? {
        ...winnerData,
        teamA: team(winnerData.teamA),
        teamB: team(winnerData.teamB),
      }
    : null;
  const maps: MapResult[] = data.result.maps.map((m) => ({
    ...m,
    lines: lines(m.lines),
  }));
  // Without a participant `meId` falls back to the first player, who is not the viewer.
  const meSteamId = data.viewerCanVote === false ? null : data.mix.meId;
  return {
    data,
    meSteamId,
    profileHref: (steamId: string) =>
      groupSlug ? `/g/${groupSlug}/p/${steamId}` : null,
    now: new Date(data.mixAt),
    explain,
    skill,
    avg: (t: Player[]) =>
      Math.round(t.reduce((s, p) => s + skill(p), 0) / t.length),
    nameOf: (id: string) => byId.get(id)?.name ?? id,
    byJoinOrder: (t: Player[]) =>
      [...t].sort(
        (a, b) => joinIndex.get(a.steamId)! - joinIndex.get(b.steamId)!,
      ),
    me: player(data.mix.meId),
    waitingFor: player(data.mix.waitingForId),
    variants: data.variants.map((v): Variant => ({
      ...v,
      teamA: team(v.teamA),
      teamB: team(v.teamB),
    })),
    lobby: data.participants.slice(0, data.lobbyCount).map((x) => ({
      player: player(x.steamId),
      joinedAt: x.joinedAt,
    })),
    outcome,
    winner,
    myVote:
      data.viewerCanVote === false
        ? null
        : (data.variants.find((v) => v.voters.includes(data.mix.meId))
            ?.number ?? null),
    real: data.showcase && {
      ...data.showcase.real,
      teamA: team(data.showcase.real.teamA),
      teamB: team(data.showcase.real.teamB),
    },
    result: {
      source: data.result.source,
      maps,
      all: lines(totals(data.result.maps)),
    },
  };
}

type Mix = ReturnType<typeof resolve>;
const MixContext = React.createContext<Mix | null>(null);
function useMix(): Mix {
  const mix = React.useContext(MixContext);
  if (!mix) throw new Error("useMix outside <MixView>");
  return mix;
}

export function MixView({
  state,
  data,
  groupSlug,
  initialPick = 0,
}: {
  state: MixState;
  data: MixViewData;
  groupSlug?: string;
  initialPick?: number;
}) {
  const mix = React.useMemo(() => resolve(data, groupSlug), [data, groupSlug]);
  const t = useT();
  const lang = useLang();
  const when = new Intl.DateTimeFormat(lang === "pl" ? "pl-PL" : "en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Warsaw",
  }).format(new Date(data.mixAt));
  // Open on the viewer's own vote: opening on variant 1 made "Move Vote" the loudest button.
  const [variantNo, setVariantNo] = React.useState(
    mix.myVote ?? data.variants[0]?.number ?? 1,
  );
  const [focusId, setFocusId] = React.useState(mix.meSteamId ?? "");
  const [previewSelected, setPreviewSelected] = React.useState(false);
  const selectPlayer = (id: string) => {
    setFocusId(id);
    setPreviewSelected(true);
  };
  const activeVariantNo = mix.variants.some((v) => v.number === variantNo)
    ? variantNo
    : (mix.variants[0]?.number ?? 1);
  const variant = mix.variants.find((v) => v.number === activeVariantNo);
  const count = state === "lobby" ? mix.lobby.length : 10;
  const canVoteNow =
    state === "voting" && !!data.viewerCanVote && !!variant?.id;
  const clubUrl =
    state === "locked" && mix.meSteamId !== null ? data.faceitClubUrl : null;
  const hasBar = data.showcase
    ? state !== "played" && state !== "balancing"
    : canVoteNow || !!clubUrl;

  return (
    <MixContext.Provider value={mix}>
      <main
        className={cn(
          "mx-auto flex w-full max-w-[460px] flex-1 flex-col md:max-w-[760px] lg:max-w-[1180px]",
          hasBar ? "pb-[76px]" : "pb-6",
        )}
      >
        <div className="px-2">
          {groupSlug && (
            <p className="text-dim mb-2 text-xs">
              <Link href={`/g/${groupSlug}`}>{data.mix.group}</Link>
              <span aria-hidden="true"> › </span>
              {t.groups.mix}
              {!data.archiveSource && ` #${data.mix.number}`}
            </p>
          )}
          {data.showcase && <ShowcaseNote />}
          <Window
            title={
              // The admin's title is the only place the start time is written; `mixAt` is when the
              // variants were generated, so it must never stand in for it on a real mix.
              data.mix.title ?? t.mix.title(data.mix.number, when)
            }
            right={
              data.archiveSource ? undefined : (
                <span aria-label={t.mix.playersOf10(count)}>
                  {count}
                  <span className="text-dim">/10</span>
                </span>
              )
            }
          >
            <StatusLine state={state} />
            {groupSlug && data.unlinkedDiscordPlayers && (
              <DiscordMissing
                names={data.unlinkedDiscordPlayers}
                groupSlug={groupSlug}
              />
            )}
            {groupSlug &&
              data.viewerIsAdmin &&
              data.discordGuildConnected &&
              (state === "locked" || state === "played") && (
                <DiscordVoice
                  mixId={data.mix.id}
                  state={state}
                  returnFailed={data.lobbyReturnFailed}
                />
              )}

            {state === "lobby" && <Lobby />}

            {state === "balancing" && (
              <BalancingPanel
                variant={variant}
                variantNo={activeVariantNo}
                onVariantChange={setVariantNo}
                focusId={focusId}
                onFocus={selectPlayer}
                showPreview={previewSelected}
              />
            )}

            {state === "voting" && (
              <div className="mt-2.5">
                <Tabs
                  label={t.variants.aria}
                  idBase="variants"
                  value={activeVariantNo}
                  onChange={setVariantNo}
                  items={mix.variants.map((v) => ({
                    value: v.number,
                    label: (
                      <>
                        {t.variants.variant(v.number)}{" "}
                        {/* The narrowest phones get two lines: count and check must not be cut. */}
                        <span
                          aria-hidden
                          className="text-gold font-bold max-[379px]:block"
                        >
                          {v.votes}
                          {v.number === mix.myVote && " ✓"}
                        </span>
                        <span className="sr-only">
                          , {t.variants.votesSr(v.votes)}
                          {v.number === mix.myVote &&
                            `, ${t.variants.yourVoteSr}`}
                        </span>
                      </>
                    ),
                  }))}
                />
                <Sheet
                  id={tabIds("variants", activeVariantNo).panel}
                  aria-labelledby={tabIds("variants", activeVariantNo).tab}
                >
                  {variant && (
                    <VariantBody
                      variant={variant}
                      focusId={focusId}
                      onFocus={selectPlayer}
                      showPreview={previewSelected}
                    />
                  )}
                  {variant && <Tally />}
                  {data.showcase && data.viewerIsAdmin && (
                    <div className="mt-2.5">
                      <AdminPanel state="voting" />
                    </div>
                  )}
                  {!data.showcase && data.viewerIsAdmin && (
                    <VotingAdminPanel state="voting" />
                  )}
                </Sheet>
              </div>
            )}

            {state === "locked" && <Locked />}
            {state === "played" && <Played initialPick={initialPick} />}

            {!data.showcase && <SwapHistory />}
            {data.viewerIsAdmin &&
              ["balancing", "voting", "locked"].includes(state) &&
              !data.showcase && <SwapPanel />}
          </Window>
          <Quip state={state} />
        </div>
        {data.showcase && (
          <ShowcaseActionBar state={state} variantNo={activeVariantNo} />
        )}
        {!data.showcase && canVoteNow && variant && (
          <VoteButton variant={variant} myVote={mix.myVote} />
        )}
        {!data.showcase && clubUrl && (
          <ActionBar>
            <a
              href={clubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bevel bg-sheet text-gold hover:bg-hover flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-[13px] font-bold no-underline hover:text-white"
            >
              {t.actions.faceitClub}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </ActionBar>
        )}
      </main>
    </MixContext.Provider>
  );
}

function ShowcaseNote() {
  const t = useT();
  return (
    <Well className="mb-2 px-2 py-1.5 text-[11px]">
      <p className="text-gold font-bold">{t.showcase.title}</p>
      <ul className="text-dim mt-0.5 space-y-0.5">
        {t.showcase.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </Well>
  );
}

function StatusLine({ state }: { state: MixState }) {
  const { data, lobby, waitingFor, result, winner } = useMix();
  const t = useT();
  const voted = data.variants.reduce((s, v) => s + v.votes, 0);
  const notVoted = lobby
    .map((x) => x.player)
    .filter((p) => !data.variants.some((v) => v.voters.includes(p.steamId)));
  const text = {
    lobby: <>{t.status.lobby(10 - lobby.length)}</>,
    balancing: <>{t.status.balancing}</>,
    voting: data.showcase ? (
      <>
        {t.status.voting(voted)}{" "}
        <b className="text-text">
          <PlayerProfileName player={waitingFor} />
        </b>
      </>
    ) : voted === 10 ? (
      <>{t.status.votingAll}</>
    ) : (
      <>
        {t.status.voting(voted)}{" "}
        {notVoted.map((p, i) => (
          <React.Fragment key={p.steamId}>
            {i > 0 && ", "}
            <b className="text-text">
              <PlayerProfileName player={p} />
            </b>
          </React.Fragment>
        ))}
      </>
    ),
    locked: (
      <>
        {t.status.lockedBefore}{" "}
        <b className="text-text">
          {winner ? t.variants.variant(winner.number) : null}
        </b>{" "}
        {t.status.lockedAfter}
      </>
    ),
    played: (
      <>
        {t.status.played(result.maps.length, t.played.sources[result.source])}
      </>
    ),
  }[state];
  return (
    <Well className="text-dim flex items-center gap-1.5 px-2 py-1.5 text-[11px]">
      <span
        aria-hidden
        className={cn(
          "size-[7px] shrink-0",
          state === "locked" || state === "played" ? "bg-dim" : "bg-gold",
        )}
      />
      <span className="min-w-0">{text}</span>
    </Well>
  );
}

function BalancingPanel({
  variant,
  variantNo,
  onVariantChange,
  focusId,
  onFocus,
  showPreview,
}: {
  variant?: Variant;
  variantNo: number;
  onVariantChange: (number: number) => void;
  focusId: string;
  onFocus: (id: string) => void;
  showPreview: boolean;
}) {
  const { data } = useMix();
  const t = useT();
  if (!data.viewerIsAdmin) return <Lobby />;
  return (
    <div className="mt-2.5 space-y-2.5">
      {data.variants.length === 0 ? (
        <>
          <Well className="p-2 text-[11px]">
            <p className="text-gold font-bold">{t.admin.previewWaiting}</p>
            <p className="text-dim mt-1">{t.admin.previewNote}</p>
          </Well>
          <Lobby />
        </>
      ) : (
        <>
          <Tabs
            label={t.variants.aria}
            idBase="variants"
            value={variantNo}
            onChange={onVariantChange}
            items={data.variants.map((item) => ({
              value: item.number,
              label: t.variants.variant(item.number),
            }))}
          />
          <Sheet
            id={tabIds("variants", variantNo).panel}
            aria-labelledby={tabIds("variants", variantNo).tab}
          >
            {variant && (
              <VariantBody
                variant={variant}
                focusId={focusId}
                onFocus={onFocus}
                showPreview={showPreview}
              />
            )}
          </Sheet>
        </>
      )}
      <VariantAdminControls />
    </div>
  );
}

function VariantAdminControls() {
  const { data } = useMix();
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (key: string, action: () => Promise<MixActionState>) => {
    setPending(key);
    setError(null);
    try {
      const result = await action();
      if (result && "error" in result) {
        setError(t.lobby.errors[result.error]);
        if (result.error === "stale") router.refresh();
      } else router.refresh();
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(null);
    }
  };
  const generation = data.generation;
  const generated = data.variants.length === 3 && generation !== undefined;
  const isPending = pending !== null;
  return (
    <Well className="p-2 text-[11px]">
      <p className="text-gold mb-1 font-bold">{t.admin.title}</p>
      <p className="text-dim mb-2">
        {generated ? t.admin.previewReady(generation) : t.admin.previewWaiting}
      </p>
      {error && (
        <p role="alert" className="text-alert mb-2">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {!generated && (
          <VButton
            primary
            disabled={isPending}
            onClick={() =>
              void run("generate", () => generateMixVariants(data.mix.id))
            }
          >
            {pending === "generate" ? t.admin.generating : t.admin.generate}
          </VButton>
        )}
        {generated && (
          <>
            <VButton
              disabled={isPending}
              onClick={() =>
                void run("reroll", () =>
                  rerollMixVariants(data.mix.id, generation),
                )
              }
            >
              {pending === "reroll" ? t.admin.rerolling : t.admin.reroll}
            </VButton>
            <VButton
              primary
              disabled={isPending}
              onClick={() =>
                void run("approve", () =>
                  approveMixVariants(data.mix.id, generation),
                )
              }
            >
              {pending === "approve" ? t.admin.approving : t.admin.approve}
            </VButton>
          </>
        )}
        <VButton
          disabled={isPending}
          onClick={() =>
            void run("reopen", () =>
              setMixStatus(data.mix.id, "balancing", "open"),
            )
          }
        >
          {pending === "reopen" ? t.admin.reopening : t.lobby.reopen}
        </VButton>
        <VButton
          danger
          disabled={isPending}
          onClick={() => {
            if (window.confirm(t.lobby.cancelConfirm))
              void run("cancel", () =>
                setMixStatus(data.mix.id, "balancing", "cancelled"),
              );
          }}
        >
          {pending === "cancel" ? t.admin.cancelling : t.lobby.cancel}
        </VButton>
      </div>
    </Well>
  );
}

function SwapPanel() {
  const { data } = useMix();
  const t = useT();
  const router = useRouter();
  const leavers = data.swapLeavers ?? [];
  const candidates = data.swapCandidates ?? [];
  const [leavingId, setLeavingId] = React.useState(leavers[0]?.playerId ?? "");
  const [joiningId, setJoiningId] = React.useState(
    candidates[0]?.playerId ?? "",
  );
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const leaving = leavers.some((p) => p.playerId === leavingId)
    ? leavingId
    : (leavers[0]?.playerId ?? "");
  const joining = candidates.some((p) => p.playerId === joiningId)
    ? joiningId
    : (candidates[0]?.playerId ?? "");
  const swap = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await swapMixParticipant(data.mix.id, leaving, joining);
      if (result && "error" in result) {
        setError(t.lobby.errors[result.error]);
        if (result.error === "stale") router.refresh();
      } else router.refresh();
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  return (
    <Well className="mt-2.5 p-2 text-[11px]">
      <p className="text-gold mb-2 font-bold">{t.admin.swapTitle}</p>
      {leavers.length > 0 && candidates.length > 0 ? (
        <div className="flex flex-col gap-1.5 sm:flex-row">
          <label className="min-w-0 flex-1">
            <span className="text-dim mb-0.5 block">{t.admin.swapLeaving}</span>
            <select
              className="sunk text-text w-full min-w-0 px-2 py-1.5"
              value={leaving}
              disabled={pending}
              onChange={(event) => setLeavingId(event.target.value)}
            >
              {leavers.map((player) => (
                <option key={player.playerId} value={player.playerId}>
                  {player.name}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 flex-1">
            <span className="text-dim mb-0.5 block">{t.admin.swapJoining}</span>
            <select
              className="sunk text-text w-full min-w-0 px-2 py-1.5"
              value={joining}
              disabled={pending}
              onChange={(event) => setJoiningId(event.target.value)}
            >
              {candidates.map((player) => (
                <option key={player.playerId} value={player.playerId}>
                  {player.name}
                </option>
              ))}
            </select>
          </label>
          <VButton
            primary
            className="self-end"
            disabled={pending || !leaving || !joining}
            onClick={() => void swap()}
          >
            {pending ? t.admin.swapping : t.admin.swap}
          </VButton>
        </div>
      ) : (
        <p className="text-dim">{t.admin.noSwapCandidates}</p>
      )}
      {error && (
        <p role="alert" className="text-alert mt-1.5">
          {error}
        </p>
      )}
    </Well>
  );
}

function SwapHistory() {
  const { data } = useMix();
  const t = useT();
  if (!data.swapLog?.length) return null;
  return (
    <Well className="mt-2.5 p-2 text-[11px]">
      <ul className="text-dim space-y-0.5">
        {data.swapLog.map((swap, index) => (
          <li key={`${swap.at}-${index}`}>
            {t.admin.swapRecorded(swap.fromName, swap.toName, swap.byName)}
          </li>
        ))}
      </ul>
    </Well>
  );
}

function Avatar({ player, size = 20 }: { player: Player; size?: number }) {
  if (!player.avatar)
    return (
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className="border-lo bg-well inline-block shrink-0 border"
      />
    );
  return (
    <Image
      src={player.avatar}
      alt=""
      width={size}
      height={size}
      unoptimized
      loading="eager"
      className="border-lo shrink-0 border"
    />
  );
}

function PlayerProfileName({
  player,
  selected = false,
  selectableRow = false,
}: {
  player: Player;
  selected?: boolean;
  selectableRow?: boolean;
}) {
  const { profileHref } = useMix();
  // In a selectable row the whole row selects the player (one meaning for a tap); the profile
  // link lives in the explanation panel instead, so voting context is not lost by accident.
  const href = selectableRow ? null : profileHref(player.steamId);
  return href ? (
    <Link
      className={cn(
        "min-w-0 truncate underline hover:no-underline",
        selected ? "text-white" : "text-gold",
      )}
      href={href}
    >
      {player.name}
    </Link>
  ) : (
    <span className="min-w-0 truncate">{player.name}</span>
  );
}

function PlayerRow({
  player,
  selected,
  onSelect,
}: {
  player: Player;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const { data, skill, meSteamId } = useMix();
  const t = useT();
  const isMe = player.steamId === meSteamId;
  const hasSkill = data.breakdowns[player.steamId] !== undefined;
  return (
    <div
      className={cn(
        "border-row relative grid w-full items-center gap-2 border-b px-1.5 py-1 text-left",
        hasSkill ? "grid-cols-[1fr_46%]" : "grid-cols-[1fr]",
        selected
          ? "bg-gold-deep text-white"
          : isMe && !onSelect
            ? "bg-row"
            : onSelect &&
              // Dim text is only 3.9:1 on the hover fill, so it brightens with the row.
              "hover:bg-hover [&:hover_.text-dim]:text-text",
      )}
    >
      {onSelect && (
        <button
          type="button"
          onClick={onSelect}
          aria-label={t.lists.showPlayerDetails(player.name)}
          aria-pressed={selected}
          className="focus-visible:outline-gold absolute inset-0 z-0 cursor-pointer"
        />
      )}
      <span
        className={cn(
          "relative z-10 flex min-w-0 items-center gap-2",
          onSelect && "pointer-events-none",
        )}
      >
        <Avatar player={player} />
        <PlayerProfileName
          player={player}
          selected={selected}
          selectableRow={Boolean(onSelect)}
        />
        {player.level > 0 && (
          <span
            className={cn("text-[10px]", selected ? "text-white" : "text-dim")}
          >
            {player.level}
          </span>
        )}
        {isMe && (
          <b
            className={cn(
              "shrink-0 text-[11px]",
              selected ? "text-white" : "text-gold",
            )}
          >
            {t.tally.you}
          </b>
        )}
      </span>
      {hasSkill && (
        <span
          className={cn("relative z-10", onSelect && "pointer-events-none")}
        >
          <SkillBar value={skill(player)} selected={selected} />
        </span>
      )}
    </div>
  );
}

function Lobby() {
  const { data, lobby, meSteamId } = useMix();
  return (
    <div className="mt-2.5">
      <LobbyList
        players={lobby.map(({ player, joinedAt }) => ({
          steamId: player.steamId,
          name: player.name,
          avatarUrl: player.avatar,
          joinedAt,
        }))}
        freeSlots={data.showcase ? 10 - lobby.length : 0}
        meSteamId={meSteamId}
        leetifyBefore={data.leetifyBefore}
      />
    </div>
  );
}

function TeamList({
  label,
  team,
  order,
  focusId,
  onFocus,
}: {
  label: string;
  team: Player[];
  /** `skill` in variant tabs (compare teams), `join` in the locked lineup (D28). */
  order: "skill" | "join";
  focusId?: string;
  onFocus?: (id: string) => void;
}) {
  const { avg, byJoinOrder, skill } = useMix();
  const sorted =
    order === "join"
      ? byJoinOrder(team)
      : [...team].sort((a, b) => skill(b) - skill(a));
  return (
    <>
      <div className="bg-window text-gold flex justify-between px-1.5 py-1 text-[11px] font-bold tracking-[0.05em] uppercase">
        {label}
        <span className="text-text">{avg(team)}</span>
      </div>
      {sorted.map((p) => (
        <PlayerRow
          key={p.steamId}
          player={p}
          selected={focusId === p.steamId}
          onSelect={onFocus && (() => onFocus(p.steamId))}
        />
      ))}
    </>
  );
}

/** Team A and Team B: stacked on phones, side by side from md. */
function Teams({
  teamA,
  teamB,
  order,
  focusId,
  onFocus,
}: {
  teamA: Player[];
  teamB: Player[];
  order: "skill" | "join";
  focusId?: string;
  onFocus?: (id: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-2.5 md:grid-cols-2">
      {(
        [
          [t.lists.teamA, teamA],
          [t.lists.teamB, teamB],
        ] as const
      ).map(([label, team]) => (
        <Well key={label}>
          <ListHead>
            <span className="flex-1">
              {t.lists.player}
              {onFocus ? t.lists.tapForDetails : ""}
            </span>
            <span className="w-[46%]">{t.lists.skill}</span>
          </ListHead>
          <TeamList
            label={label}
            team={team}
            order={order}
            focusId={focusId}
            onFocus={onFocus}
          />
        </Well>
      ))}
    </div>
  );
}

function Odds({
  avgA,
  avgB,
  winProbA,
}: {
  avgA: number;
  avgB: number;
  winProbA: number;
}) {
  const t = useT();
  const pa = Math.round(winProbA * 100);
  return (
    <div className="mb-2 flex items-end justify-between">
      <div>
        <div className="text-dim text-[11px]">{t.odds.winChance}</div>
        <div className="text-gold text-[24px] leading-none font-bold tracking-[-0.02em]">
          {pa}
          <span className="text-text"> : {100 - pa}</span>
        </div>
      </div>
      <div className="text-right">
        <div className="text-dim text-[11px]">{t.odds.avgS}</div>
        <div>
          <b>{Math.round(avgA)}</b>{" "}
          <span className="text-dim">{t.odds.vs}</span>{" "}
          <b>{Math.round(avgB)}</b>
        </div>
      </div>
    </div>
  );
}

function VariantBody({
  variant,
  focusId,
  onFocus,
  showPreview,
  children,
}: {
  variant: Variant;
  focusId: string;
  onFocus: (id: string) => void;
  showPreview: boolean;
  /** Shown right under the teams, e.g. the vote button. */
  children?: React.ReactNode;
}) {
  const { data } = useMix();
  const everyone = [...variant.teamA, ...variant.teamB];
  const focused = everyone.find((p) => p.steamId === focusId) ?? everyone[0];
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-3">
      <div>
        <Odds
          avgA={variant.engine.avgA}
          avgB={variant.engine.avgB}
          winProbA={variant.engine.winProbA}
        />
        <Labels variant={variant} />
        <Teams
          teamA={variant.teamA}
          teamB={variant.teamB}
          order="skill"
          focusId={focusId}
          onFocus={onFocus}
        />
        {children}
      </div>
      <div className="lg:[&>details:first-child]:mt-0">
        <Explanation player={focused} everyone={everyone} variant={variant} />
        {showPreview && (
          <LeetifyPreviewCard
            key={focused.steamId}
            player={focused}
            before={data.leetifyBefore}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Variant labels (D28): engine's "Most even" / "Fresh split" plus "Leading" from the vote count.
 * The row keeps its height when a variant has no labels, so the teams never jump between tabs.
 */
function Labels({ variant }: { variant: Variant }) {
  const { variants } = useMix();
  const t = useT();
  const top = Math.max(...variants.map((v) => v.votes));
  const LABELS = { "most-even": t.variants.mostEven, fresh: t.variants.fresh };
  const leading =
    variant.votes === top &&
    variants.filter((v) => v.votes === top).length === 1;
  const labels = [
    ...variant.engine.labels.map((l) => LABELS[l]),
    ...(leading ? [t.variants.leading] : []),
  ];
  return (
    <div className="mb-2 flex h-[19px] flex-wrap gap-1 overflow-hidden">
      {labels.map((l) => (
        <Badge key={l}>{l}</Badge>
      ))}
    </div>
  );
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
/** "25.08–24.09": a mix's window, always ending at the mix, never at today. */
const dates = (from: string, to: string) => `${ddmm(from)}–${ddmm(to)}`;

const signed = (n: number) =>
  n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0";

/**
 * "How was this calculated?" for the focused player. Every player's text is rendered in the same
 * grid cell and only the focused one is visible, so the panel is always as tall as the longest
 * explanation and the page never jumps when you tap through players.
 */
function Explanation({
  player,
  everyone,
  variant,
}: {
  player: Player;
  everyone: Player[];
  variant: Variant;
}) {
  const t = useT();
  const { profileHref } = useMix();
  return (
    <details open className="group mt-2.5">
      <summary className="bevel bg-window hover:bg-hover flex cursor-pointer list-none items-center justify-between px-2 py-1.5 select-none">
        <span>
          {t.explain.title} <b className="text-text">{player.name}</b>
        </span>
        <ChevronDown
          aria-hidden
          className="text-dim size-3.5 group-open:rotate-180"
        />
      </summary>
      <Well className="grid p-2">
        {profileHref(player.steamId) && (
          <Link
            href={profileHref(player.steamId)!}
            className="mb-1.5 justify-self-start text-[11px]"
          >
            {t.explain.openProfile(player.name)}
          </Link>
        )}
        {everyone.map((p) => (
          <div
            key={p.steamId}
            aria-hidden={p.steamId !== player.steamId}
            className={cn(
              "[grid-area:1/1]",
              p.steamId !== player.steamId && "invisible",
            )}
          >
            <PlayerExplanation player={p} variant={variant} />
          </div>
        ))}
      </Well>
    </details>
  );
}

function PlayerExplanation({
  player,
  variant,
}: {
  player: Player;
  variant: Variant;
}) {
  const { data, explain, nameOf } = useMix();
  const t = useT();
  const lang = useLang();
  const x = explain(player);
  const input = data.skillInputs?.[player.steamId];
  const lineupElo = Number(input?.resolvedElo ?? x.E).toLocaleString(
    lang === "pl" ? "pl-PL" : "en-GB",
  );
  const w = x.weights;
  const c = x.contributions;
  const v = variant.engine;
  const config = data.config;
  const weighted = (weight: number, k: string) =>
    weight === 1 ? k : `${weight}·${k}`;
  const penalties = v.penalties.reduce((s, p) => s + p.pp, 0);
  const duos = [
    v.duos.top && ([true, v.duos.top] as const),
    v.duos.bottom && ([false, v.duos.bottom] as const),
  ].filter((d) => !!d);
  return (
    <>
      <p className="text-gold mb-1.5 text-[11px] font-bold">
        S = {weighted(w.elo, "E")} + {weighted(w.faceitForm, "F")} +{" "}
        {weighted(w.mixForm, "M")} + {weighted(w.activity, "A")} = {c.E}{" "}
        {[c.F, c.M, c.A].map((n) => (n < 0 ? `− ${-n} ` : `+ ${n} `))}= {x.S}
      </p>
      <Term
        k="E"
        name={t.explain.eName}
        value={c.E}
        note={
          input?.eloSource === "faceit"
            ? t.explain.eFaceitAtLineup(lineupElo, player.level)
            : input?.eloSource === "group-manual"
              ? t.explain.eManualAtLineup(lineupElo)
              : input?.eloSource === "mix-mean"
                ? t.explain.eMixMeanAtLineup(lineupElo)
                : input?.eloSource === "neutral-default"
                  ? t.explain.eNeutralAtLineup(lineupElo)
                  : input?.eloSource === "swap-slot"
                    ? t.explain.eSwapAtLineup(
                        lineupElo,
                        input.swapInheritedFrom ?? "",
                      )
                    : t.explain.eManualAtLineup(lineupElo)
        }
      />
      <Term
        k="F"
        name={t.explain.fName(config.form.windowDays)}
        value={signed(c.F)}
        note={
          input?.faceitFormAvailable === false
            ? t.explain.fUnavailable
            : formNote(x, config, t)
        }
      />
      <Term
        k="M"
        name={t.explain.mName(w.mixForm)}
        value={signed(c.M)}
        note={
          x.mix.status === "ok"
            ? t.explain.mNote({
                maps: x.mix.maps,
                player: x.mix.playerRating!.toFixed(2),
                group: x.mix.groupRating!.toFixed(2),
                shrunk: x.mix.shrunkRating!.toFixed(2),
                raw: signed(Math.round(x.mix.raw)),
                mult: x.mix.multiplier.toFixed(2),
                up: x.mix.direction === "up",
                elo: x.E,
                cap:
                  x.mix.clamped || x.mix.rawClamped
                    ? t.explain.capped(data.config.mix.max)
                    : "",
              })
            : t.explain.mNone
        }
      />
      <Term
        k="A"
        name={t.explain.aName(x.activity.windowDays)}
        value={signed(c.A)}
        note={activityNote(x, config, t)}
      />
      <p className="text-dim mt-2 text-[11px]">
        {t.explain.cost({
          imbalance: v.imbalance.toFixed(1),
          penalties,
          cost: v.cost.toFixed(1),
          rank: v.rank,
          of: data.candidateCount,
        })}{" "}
        {data.alwaysTogether.length === 0
          ? t.explain.noPairs
          : t.explain.pairs(
              data.alwaysTogether
                .map(([a, b]) => `${nameOf(a)} + ${nameOf(b)}`)
                .join(", "),
              data.config.pairSpread.maxExtraCost,
            )}
        {duos.map(([top, d]) => (
          <React.Fragment key={String(top)}>
            {" "}
            {t.explain.duo(
              top,
              nameOf(d.ids[0]),
              nameOf(d.ids[1]),
              d.split,
              d.mode,
            )}
          </React.Fragment>
        ))}
      </p>
    </>
  );
}

function formNote(x: SkillBreakdown, config: MixViewData["config"], t: Dict) {
  const f = x.form;
  const cfg = config.form;
  if (f.status === "no-recent-matches")
    return t.explain.fNoRecent(dates(f.windowFrom, f.windowTo));
  if (f.status === "thin-baseline")
    return t.explain.fThin(f.matches, f.baselineMatches, cfg.minBaseline);
  if (f.status === "invalid-baseline") return t.explain.fInvalid;
  const cap = (hit: boolean) => (hit ? t.explain.capped(cfg.max) : "");
  return t.explain.fParts({
    n: f.matches,
    span: dates(f.windowFrom, f.windowTo),
    window: f.windowRating!.toFixed(2),
    base: f.baselineRating!.toFixed(2),
    baseN: f.baselineMatches,
    ratio: f.ratio!.toFixed(2),
    shrunk: f.shrunkRatio!.toFixed(2),
    k: cfg.shrinkK,
    beta: cfg.beta,
    delta: (f.shrunkRatio! - 1).toFixed(3),
    raw: signed(Math.round(f.raw)),
    rawCap: cap(f.rawClamped),
    mult: f.multiplier.toFixed(2),
    up: f.direction === "up",
    elo: x.E,
    cap: cap(f.clamped),
  });
}

function activityNote(
  x: SkillBreakdown,
  config: MixViewData["config"],
  t: Dict,
) {
  const a = x.activity;
  if (a.status === "no-data") return t.explain.aNoData;
  const anchors = config.activity.anchors;
  const [first, top] = [anchors[0], anchors[anchors.length - 1]];
  return t.explain.aNote({
    sessions: a.sessions,
    span: dates(a.windowFrom, a.windowTo),
    last:
      a.sessions === 0 && a.lastPlayedAt ? a.lastPlayedAt.slice(0, 10) : null,
    neutral: anchors.find((x) => x.value === 0)?.sessions,
    worst: signed(first.value),
    topSessions: top.sessions,
    top: signed(top.value),
  });
}

function Term({
  k,
  name,
  value,
  note,
}: {
  k: string;
  name: string;
  value: React.ReactNode;
  note?: string;
}) {
  return (
    <div className="border-sheet grid grid-cols-[1.25rem_1fr_auto] items-baseline gap-x-1.5 border-b border-dotted py-1">
      <b className="text-gold">{k}</b>
      <span>{name}</span>
      <b>{value}</b>
      {note && (
        <p className="text-dim col-start-2 col-end-4 text-[11px]">{note}</p>
      )}
    </div>
  );
}

/** Public votes: who voted for which variant, and who has not voted yet. */
function Tally() {
  const { variants, me, data } = useMix();
  const t = useT();
  const byId = new Map(data.players.map((p) => [p.steamId, p]));
  const top = Math.max(...variants.map((v) => v.votes));
  const voted = new Set(variants.flatMap((variant) => variant.voters));
  const notVoted = data.participants
    .map((participant) => byId.get(participant.steamId))
    .filter(
      (player): player is Player => !!player && !voted.has(player.steamId),
    );
  return (
    <section aria-label={t.tally.aria} className="mt-2.5">
      <div className="grid grid-cols-3 gap-1.5">
        {variants.map((v) => (
          <Well key={v.number} className="min-w-0">
            <div className="bg-window text-dim border-lo flex items-baseline justify-between border-b px-1.5 py-1 text-[10px] tracking-[0.06em] uppercase">
              <span className="truncate">{t.variants.variant(v.number)}</span>
              <b
                className={cn(
                  "text-[13px] tracking-normal",
                  v.votes === top && top > 0 ? "text-gold" : "text-text",
                )}
              >
                {v.votes}
              </b>
            </div>
            <ul className="min-h-[104px] py-0.5">
              {v.voters.map((id) => {
                const p = byId.get(id)!;
                const isMe =
                  (data.showcase || data.viewerCanVote) && id === me.steamId;
                return (
                  <li
                    key={id}
                    className={cn(
                      "flex items-center gap-1.5 px-1.5 py-0.5 text-[11px]",
                      isMe && "text-gold font-bold",
                    )}
                  >
                    <Avatar player={p} size={14} />
                    <span className="truncate">
                      {isMe ? t.tally.you : <PlayerProfileName player={p} />}
                      {data.proxyVotes?.[id] &&
                        ` (${t.tally.castBy(data.proxyVotes[id])})`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Well>
        ))}
      </div>
      {notVoted.length > 0 && (
        <p className="text-dim mt-1.5 px-0.5 text-[11px]">
          {t.tally.publicNotVoted}{" "}
          <b className="text-text">
            {notVoted.map((player, index) => (
              <React.Fragment key={player.steamId}>
                {index > 0 && ", "}
                <PlayerProfileName player={player} />
              </React.Fragment>
            ))}
          </b>
        </p>
      )}
    </section>
  );
}

function Locked() {
  const { winner, outcome, real, data, nameOf, meSteamId } = useMix();
  const t = useT();
  const lockedWinner = winner!;
  const myTeam = lockedWinner.teamA.some((p) => p.steamId === meSteamId)
    ? "A"
    : lockedWinner.teamB.some((p) => p.steamId === meSteamId)
      ? "B"
      : null;
  const voterNames = lockedWinner.voters.map(nameOf).join(", ");
  const tie = outcome.tied.length > 1;
  const winningVotes = data.winningVotes ?? lockedWinner.votes;
  return (
    <div className="mt-2.5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-3">
      <div>
        {myTeam && (
          <p className="text-gold mb-2 px-0.5 text-[16px] font-bold">
            {t.locked.yourTeam(myTeam)}
          </p>
        )}
        <Well className="mb-2 flex flex-wrap items-baseline gap-x-2 px-2 py-1.5">
          <b className="text-text text-[13px]">
            {t.locked.won(lockedWinner.number)}
          </b>
          <span className="text-dim text-[11px]">
            {tie
              ? t.locked.tie(
                  winningVotes,
                  outcome.tied
                    .filter((n) => n !== lockedWinner.number)
                    .join(t.locked.and),
                )
              : t.locked.ofVotes(winningVotes)}
            {voterNames && ` (${voterNames})`}
          </span>
        </Well>
        <Odds
          avgA={lockedWinner.engine.avgA}
          avgB={lockedWinner.engine.avgB}
          winProbA={lockedWinner.engine.winProbA}
        />
        <Teams
          teamA={lockedWinner.teamA}
          teamB={lockedWinner.teamB}
          order="join"
        />
      </div>
      <div className="mt-2.5 space-y-2.5 lg:mt-0">
        <Well className="p-2">
          <p className="text-gold mb-1 flex items-center gap-1.5 font-bold">
            <Lock className="size-3.5" aria-hidden /> {t.locked.howToPlay}
          </p>
          <ol className="text-dim list-decimal space-y-0.5 pl-5">
            {t.locked.steps.map((step, index) => (
              <li key={step}>
                {index === 0 && !data.showcase ? (
                  data.faceitClubUrl ? (
                    <a
                      href={data.faceitClubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t.locked.openClub}{" "}
                      <ExternalLink className="inline size-3" aria-hidden />
                    </a>
                  ) : (
                    t.locked.noClub
                  )
                ) : (
                  step
                )}
              </li>
            ))}
          </ol>
        </Well>
        {real && (
          <Well className="p-2 text-[11px]">
            <p className="text-gold mb-1 font-bold">{t.locked.realTitle}</p>
            <p className="text-dim">
              {t.locked.realText(
                `${Math.round(real.winProbA * 100)} : ${100 - Math.round(real.winProbA * 100)}`,
                real.rank,
              )}
            </p>
            <p className="text-dim mt-1">
              A:{" "}
              {real.teamA.map((player, index) => (
                <React.Fragment key={player.steamId}>
                  {index > 0 && ", "}
                  <PlayerProfileName player={player} />
                </React.Fragment>
              ))}
              <br />
              B:{" "}
              {real.teamB.map((player, index) => (
                <React.Fragment key={player.steamId}>
                  {index > 0 && ", "}
                  <PlayerProfileName player={player} />
                </React.Fragment>
              ))}
            </p>
          </Well>
        )}
        {data.showcase && data.viewerIsAdmin && <AdminPanel state="locked" />}
        {!data.showcase && data.viewerIsAdmin && (
          <VotingAdminPanel state="locked" />
        )}
      </div>
    </div>
  );
}

/**
 * Group admin controls (D33). Voting never closes by itself on the 10th vote (a misclick could not
 * be undone): it closes when an admin says so, or 60 minutes after the last vote once all ten
 * have voted. Admins can reopen it until the match starts, on the same approved variants (D37).
 */
function AdminPanel({ state }: { state: "voting" | "locked" }) {
  const t = useT();
  return (
    <Well className="p-2 text-[11px]">
      <p className="text-gold mb-1 font-bold">{t.admin.title}</p>
      <p className="text-dim mb-2">
        {state === "voting" ? t.admin.voting : t.admin.locked}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {state === "voting" ? (
          <>
            <VButton className="px-2 py-1.5 text-[11px]">
              {t.admin.close}
            </VButton>
            <VButton className="px-2 py-1.5 text-[11px]">
              {t.admin.proxy}
            </VButton>
          </>
        ) : (
          <>
            <VButton className="px-2 py-1.5 text-[11px]">
              {t.admin.reopen}
            </VButton>
            <VButton className="px-2 py-1.5 text-[11px]">
              {t.admin.result}
            </VButton>
          </>
        )}
      </div>
    </Well>
  );
}

function VotingAdminPanel({ state }: { state: "voting" | "locked" }) {
  const { data, variants } = useMix();
  const t = useT();
  const router = useRouter();
  const targets = data.proxyTargets ?? [];
  const [voterChoice, setVoterId] = React.useState(targets[0]?.playerId ?? "");
  const [variantChoice, setVariantId] = React.useState(variants[0]?.id ?? "");
  // A swap or a refresh can drop the remembered choice from the list; fall back to what the
  // select actually shows instead of sending a stale id.
  const voterId = targets.some((p) => p.playerId === voterChoice)
    ? voterChoice
    : (targets[0]?.playerId ?? "");
  const variantId = variants.some((v) => v.id === variantChoice)
    ? variantChoice
    : (variants[0]?.id ?? "");
  const canCancel = state === "voting" || !data.matchStartedAt;
  const noVotes = variants.every((v) => v.votes === 0);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showProxy, setShowProxy] = React.useState(false);
  const [showResults, setShowResults] = React.useState(false);
  const [maps, setMaps] = React.useState([
    { mapName: "", scoreA: "", scoreB: "" },
  ]);
  const run = async (action: () => Promise<MixActionState>) => {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      if (result && "error" in result) {
        setError(t.lobby.errors[result.error]);
        if (result.error === "stale") router.refresh();
      } else router.refresh();
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  return (
    <Well className="mt-2.5 p-2 text-[11px]">
      <p className="text-gold mb-1 font-bold">{t.admin.title}</p>
      <p className="text-dim mb-2">
        {data.matchStartedAt
          ? t.admin.matchStarted
          : state === "voting"
            ? t.admin.voting
            : t.admin.locked}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {state === "voting" ? (
          <>
            <VButton
              disabled={pending}
              onClick={() => {
                if (!noVotes || window.confirm(t.admin.closeEmptyConfirm))
                  void run(() => closeMixVoting(data.mix.id));
              }}
            >
              {t.admin.close}
            </VButton>
            <VButton
              disabled={pending}
              onClick={() => setShowProxy(!showProxy)}
            >
              {t.admin.proxy}
            </VButton>
          </>
        ) : !data.matchStartedAt ? (
          <>
            <VButton
              disabled={pending}
              onClick={() => void run(() => reopenMixVoting(data.mix.id))}
            >
              {t.admin.reopen}
            </VButton>
            <VButton
              disabled={pending}
              onClick={() => {
                if (window.confirm(t.admin.startConfirm))
                  void run(() => startMixMatch(data.mix.id));
              }}
            >
              {t.admin.startMatch}
            </VButton>
          </>
        ) : null}
        {state === "locked" && (
          <VButton
            disabled={pending}
            onClick={() => setShowResults(!showResults)}
          >
            {t.admin.result}
          </VButton>
        )}
        {canCancel && (
          <VButton
            danger
            disabled={pending}
            onClick={() => {
              if (window.confirm(t.lobby.cancelConfirm))
                void run(() => setMixStatus(data.mix.id, state, "cancelled"));
            }}
          >
            {t.lobby.cancel}
          </VButton>
        )}
      </div>
      <dl className="text-dim mt-2 space-y-0.5">
        {(
          [
            ...(state === "voting"
              ? (["close", "proxy"] as const)
              : ([
                  ...(data.matchStartedAt
                    ? []
                    : (["reopen", "startMatch"] as const)),
                  "result",
                  "faceit",
                ] as const)),
            ...(canCancel ? (["cancel"] as const) : []),
          ] as const
        ).map((key) => (
          <div key={key}>
            <dt className="text-text inline font-bold">
              {key === "faceit"
                ? t.admin.faceitTitle
                : key === "cancel"
                  ? t.lobby.cancel
                  : t.admin[key]}
              :
            </dt>{" "}
            <dd className="inline">{t.admin.help[key]}</dd>
          </div>
        ))}
      </dl>
      {showResults && state === "locked" && (
        <form
          className="mt-2 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = maps.map((map) => ({
              mapName: map.mapName,
              scoreA: Number(map.scoreA),
              scoreB: Number(map.scoreB),
            }));
            if (maps.some((map) => map.scoreA === "" || map.scoreB === "")) {
              setError(t.lobby.errors.result);
              return;
            }
            if (window.confirm(t.admin.resultConfirm))
              void run(() => recordManualResults(data.mix.id, parsed));
          }}
        >
          <p className="text-dim">{t.admin.resultHint}</p>
          {maps.map((map, index) => (
            <div key={index} className="flex flex-wrap items-end gap-1.5">
              <label>
                <span className="text-dim mb-0.5 block">
                  {t.admin.mapName(index + 1)}
                </span>
                <input
                  className="sunk text-text w-32 px-2 py-1.5"
                  maxLength={60}
                  value={map.mapName}
                  onChange={(event) =>
                    setMaps((rows) =>
                      rows.map((row, i) =>
                        i === index
                          ? { ...row, mapName: event.target.value }
                          : row,
                      ),
                    )
                  }
                  disabled={pending}
                />
              </label>
              {(["scoreA", "scoreB"] as const).map((team) => (
                <label key={team}>
                  <span className="text-dim mb-0.5 block">
                    {team === "scoreA" ? t.admin.teamA : t.admin.teamB}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={32767}
                    required
                    className="sunk text-text w-16 px-2 py-1.5"
                    value={map[team]}
                    onChange={(event) =>
                      setMaps((rows) =>
                        rows.map((row, i) =>
                          i === index
                            ? { ...row, [team]: event.target.value }
                            : row,
                        ),
                      )
                    }
                    disabled={pending}
                  />
                </label>
              ))}
              {maps.length > 1 && (
                <VButton
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    setMaps((rows) => rows.filter((_, i) => i !== index))
                  }
                >
                  {t.admin.removeMap}
                </VButton>
              )}
            </div>
          ))}
          <div className="flex gap-1.5">
            <VButton
              type="button"
              disabled={pending}
              onClick={() =>
                setMaps((rows) => [
                  ...rows,
                  { mapName: "", scoreA: "", scoreB: "" },
                ])
              }
            >
              {t.admin.addMap}
            </VButton>
            <VButton primary type="submit" disabled={pending}>
              {t.admin.saveResult}
            </VButton>
          </div>
        </form>
      )}
      {state === "locked" && <FaceitImportPanel mixId={data.mix.id} />}
      {showProxy && state === "voting" && (
        <div className="mt-2 flex flex-wrap items-end gap-1.5">
          <label>
            <span className="text-dim mb-0.5 block">{t.admin.proxyPlayer}</span>
            <select
              className="sunk text-text px-2 py-1.5"
              value={voterId}
              onChange={(event) => setVoterId(event.target.value)}
              disabled={pending}
            >
              {targets.map((target) => (
                <option key={target.playerId} value={target.playerId}>
                  {target.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-dim mb-0.5 block">
              {t.admin.proxyVariant}
            </span>
            <select
              className="sunk text-text px-2 py-1.5"
              value={variantId}
              onChange={(event) => setVariantId(event.target.value)}
              disabled={pending}
            >
              {variants.map((variant) => (
                <option key={variant.number} value={variant.id}>
                  {t.variants.variant(variant.number)}
                </option>
              ))}
            </select>
          </label>
          <VButton
            primary
            disabled={pending || !voterId || !variantId}
            onClick={() =>
              void run(() => castProxyMixVote(data.mix.id, voterId, variantId))
            }
          >
            {t.admin.proxy}
          </VButton>
        </div>
      )}
      {error && (
        <p role="alert" className="text-alert mt-2">
          {error}
        </p>
      )}
    </Well>
  );
}

function FaceitImportPanel({
  mixId,
  enrich = false,
}: {
  mixId: string;
  enrich?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [roomLink, setRoomLink] = React.useState("");
  const [candidates, setCandidates] = React.useState<FaceitCandidate[] | null>(
    null,
  );
  const [selected, setSelected] = React.useState<string[]>([]);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const find = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await findFaceitMatches(mixId, roomLink);
      if ("error" in result) setError(t.lobby.errors[result.error]);
      else {
        setCandidates(result.candidates);
        setSelected(
          result.candidates
            // A room from before the lock may be another mix's: the admin ticks it knowingly.
            .filter(
              (candidate) =>
                candidate.teamAIsFaction1 !== null &&
                !candidate.startedBeforeLock,
            )
            .map((candidate) => candidate.id),
        );
        if (
          roomLink &&
          !result.candidates.some(
            (candidate) => candidate.id === faceitRoomId(roomLink),
          )
        )
          setError(t.admin.faceitRoomRejected);
      }
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  const importSelected = async () => {
    if (
      !selected.length ||
      !window.confirm(
        enrich
          ? t.admin.faceitEnrichConfirm(selected.length)
          : t.admin.faceitImportConfirm(selected.length),
      )
    )
      return;
    setPending(true);
    setError(null);
    try {
      const result = await importFaceitMatches(mixId, selected, roomLink);
      if (result && "error" in result) setError(t.lobby.errors[result.error]);
      else router.refresh();
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="border-hi mt-3 border-t pt-2">
      <p className="text-gold mb-1 font-bold">{t.admin.faceitTitle}</p>
      <p className="text-dim mb-2">
        {enrich ? t.admin.faceitEnrichHint : t.admin.faceitHint}
      </p>
      <div className="flex flex-wrap items-end gap-1.5">
        <label className="min-w-0 flex-1">
          <span className="text-dim mb-0.5 block">
            {t.admin.faceitRoomLink}
          </span>
          <input
            type="text"
            className="sunk text-text w-full min-w-40 px-2 py-1.5"
            value={roomLink}
            placeholder="https://www.faceit.com/en/cs2/room/…"
            onChange={(event) => setRoomLink(event.target.value)}
            disabled={pending}
          />
        </label>
        <VButton disabled={pending} onClick={() => void find()}>
          {pending ? t.admin.faceitFinding : t.admin.faceitFind}
        </VButton>
      </div>
      {candidates && (
        <div className="mt-2 space-y-1.5">
          {candidates.length === 0 && (
            <p className="text-dim">{t.admin.faceitEmpty}</p>
          )}
          {candidates.map((candidate) => (
            <div
              key={candidate.id}
              className="bg-row flex items-start gap-2 px-2 py-1.5"
            >
              <label className="flex min-w-0 flex-1 items-start gap-2">
                <input
                  type="checkbox"
                  checked={selected.includes(candidate.id)}
                  disabled={pending || candidate.teamAIsFaction1 === null}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, candidate.id]
                        : current.filter((id) => id !== candidate.id),
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {candidate.map ?? t.admin.faceitUnknownMap} ·{" "}
                    {candidate.score1 ?? "?"}:{candidate.score2 ?? "?"} ·{" "}
                    {candidate.coverage}/10
                  </span>
                  <span className="text-dim block">
                    {new Date(candidate.startedAt).toLocaleString(
                      lang === "pl" ? "pl-PL" : "en-GB",
                      { timeZone: "Europe/Warsaw" },
                    )}{" "}
                    ·{" "}
                    {candidate.lineupMismatch.length
                      ? t.admin.faceitMismatch(candidate.lineupMismatch.length)
                      : t.admin.faceitLineupOk}
                  </span>
                  {candidate.startedBeforeLock && (
                    <span className="text-text block">
                      {t.admin.faceitBeforeLock}
                    </span>
                  )}
                  {candidate.teamAIsFaction1 === null && (
                    <span className="text-alert block">
                      {t.admin.faceitAmbiguous}
                    </span>
                  )}
                </span>
              </label>
              <a
                href={candidate.roomUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-gold underline"
              >
                {t.admin.faceitOpenRoom}
              </a>
            </div>
          ))}
          {candidates.length > 0 && (
            <VButton
              primary
              disabled={pending || selected.length === 0}
              onClick={() => void importSelected()}
            >
              {t.admin.faceitImport(selected.length)}
            </VButton>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-alert mt-2">
          {error}
        </p>
      )}
    </div>
  );
}

function VoteButton({
  variant,
  myVote,
}: {
  variant: Variant;
  myVote: number | null;
}) {
  const { data } = useMix();
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const vote = async () => {
    if (!variant.id) return;
    setPending(true);
    setError(null);
    try {
      const result = await castMixVote(data.mix.id, variant.id);
      if (result && "error" in result) {
        setError(t.lobby.errors[result.error]);
        if (result.error === "stale") router.refresh();
      } else router.refresh();
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  return (
    <ActionBar
      note={
        error && (
          <p role="alert" className="text-alert text-[11px]">
            {error}
          </p>
        )
      }
    >
      <VButton
        primary
        className="flex-1"
        disabled={pending || myVote === variant.number}
        onClick={() => void vote()}
      >
        {pending
          ? t.actions.savingVote
          : myVote === variant.number
            ? t.actions.yourVote(variant.number)
            : myVote === null
              ? t.actions.vote(variant.number)
              : t.actions.moveVote(variant.number)}
      </VButton>
    </ActionBar>
  );
}

function Played({ initialPick }: { initialPick: number }) {
  const mix = useMix();
  const { result, data, winner } = mix;
  const t = useT();
  const [pick, setPick] = React.useState(
    initialPick > 0 && initialPick <= result.maps.length ? initialPick : 0,
  );
  const { wonA, wonB, rounds } = mapResultSummary(data.result.maps);
  const map = result.maps[pick - 1] ?? null;
  const [demoSection, setDemoSection] = React.useState<{
    map: string;
    view: "scoreboard" | "rounds";
  } | null>(null);
  const mapKey = map?.id ?? map?.map ?? "";
  const roundsSelected = Boolean(
    map?.demo && demoSection?.map === mapKey && demoSection.view === "rounds",
  );
  const viewerCanAttachDemo =
    (data as MixViewData & { viewerCanAttachDemo?: boolean })
      .viewerCanAttachDemo === true &&
    // Without a recorded scoreboard the demo would set the ratings, so only an admin may add it.
    (data.viewerIsAdmin || map?.lines?.length === 10);
  const scoreA = map?.a ?? wonA;
  const scoreB = map?.b ?? wonB;
  const winnerText =
    scoreA === scoreB
      ? t.played.draw
      : t.played.teamWon(scoreA > scoreB ? "A" : "B");
  return (
    <div className="mt-2.5">
      {/* Map score chips double as the scoreboard picker: they wrap for any number of maps,
          where tabs would truncate (DESIGN.md, Chips). */}
      <div
        role="group"
        aria-label={t.played.scoreboardFor}
        className="flex flex-wrap gap-1"
      >
        {[
          { value: 0, label: t.played.allMaps, a: null, b: null },
          ...result.maps.map((m, index) => ({
            value: index + 1,
            label: m.map,
            a: m.a,
            b: m.b,
          })),
        ].map((chip) => {
          const on = pick === chip.value;
          const lead = (x: number | null, y: number | null) =>
            x !== null && y !== null && x > y;
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={on}
              onClick={() => setPick(chip.value)}
              className={cn(
                "min-h-8 px-2 py-1 text-[11px] whitespace-nowrap",
                on
                  ? "sunk bg-gold-deep text-white"
                  : "bevel bg-window text-text hover:bg-hover",
              )}
            >
              {chip.label}
              {chip.a !== null && chip.b !== null && (
                <>
                  {" · "}
                  <span
                    className={cn(
                      "font-bold tabular-nums",
                      !on && lead(chip.a, chip.b) && "text-gold",
                    )}
                  >
                    {chip.a}
                  </span>
                  :
                  <span
                    className={cn(
                      "font-bold tabular-nums",
                      !on && lead(chip.b, chip.a) && "text-gold",
                    )}
                  >
                    {chip.b}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-1.5">
        <Well className="mb-2 px-2 py-3 text-center">
          <div className="text-dim text-[11px]">
            {map ? map.map : t.played.seriesResult(result.maps.length)}
          </div>
          <div className="flex items-end justify-center gap-3 leading-none">
            <div className="min-w-16 text-center">
              <div className="text-dim text-[11px]">{t.lists.team("A")}</div>
              <b
                className={cn(
                  "text-[52px]",
                  scoreA > scoreB ? "text-gold" : "text-text",
                )}
              >
                {scoreA}
              </b>
            </div>
            <span className="text-dim pb-1 text-[32px]">:</span>
            <div className="min-w-16 text-center">
              <div className="text-dim text-[11px]">{t.lists.team("B")}</div>
              <b
                className={cn(
                  "text-[52px]",
                  scoreB > scoreA ? "text-gold" : "text-text",
                )}
              >
                {scoreB}
              </b>
            </div>
          </div>
          <b className="text-gold mt-1 block text-[13px]">{winnerText}</b>
          <p className="text-dim mt-0.5 text-[11px]">
            {map
              ? t.played.mapRounds(map.a + map.b)
              : t.played.mapRounds(rounds)}
          </p>
        </Well>
        {(data.showcase || data.archiveSource) && (
          <p className="text-dim mt-2.5 mb-1 px-0.5 text-[11px] lg:mt-0">
            {data.archiveSource
              ? t.played.archiveNote(data.archiveSource)
              : t.played.realNote}
          </p>
        )}
        {!map && (
          <div className="mb-2 grid gap-1.5 sm:grid-cols-2">
            {result.maps.map((item, index) => (
              <button
                key={index}
                onClick={() => setPick(index + 1)}
                className="bevel bg-window hover:bg-hover flex min-w-0 items-center gap-2 p-1.5 text-left"
              >
                <MapArtwork name={item.map} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate">{item.map}</b>
                  <span className="text-dim text-[11px]">
                    {item.a === item.b
                      ? t.played.draw
                      : t.played.teamWon(item.a > item.b ? "A" : "B")}
                  </span>
                </span>
                <b className="shrink-0 text-[13px]">
                  <span className={item.a > item.b ? "text-gold" : "text-text"}>
                    {item.a}
                  </span>
                  <span className="text-dim">:</span>
                  <span className={item.b > item.a ? "text-gold" : "text-text"}>
                    {item.b}
                  </span>
                </b>
              </button>
            ))}
          </div>
        )}
        {map && (
          <div className="bevel bg-window mb-2 flex items-center gap-2 p-1.5">
            <MapArtwork name={map.map} />
            <span className="min-w-0">
              <b className="block truncate">{map.map}</b>
              <span className="text-dim text-[11px]">
                {t.played.mapArtwork}
              </span>
            </span>
          </div>
        )}
        {map?.demo && (
          <div className="mt-3 mb-2">
            <Tabs
              label={t.played.scoreboardFor}
              value={roundsSelected ? "rounds" : "scoreboard"}
              onChange={(view: "scoreboard" | "rounds") =>
                setDemoSection({ map: mapKey, view })
              }
              items={[
                { value: "scoreboard", label: t.demo.scoreboardTab },
                {
                  value: "rounds",
                  label: t.demo.roundsTab(map.demo.rounds.length),
                },
              ]}
            />
          </div>
        )}
        <div
          hidden={roundsSelected}
          role={map?.demo ? "tabpanel" : undefined}
          aria-label={map?.demo ? t.demo.scoreboardTab : undefined}
        >
          <p className="text-dim mt-2.5 mb-1 px-0.5 text-[11px]">
            {map ? t.played.mapStats : t.played.totalStats}
          </p>
          {map && (map.roomUrl || map.demoUrl) && (
            <div className="mb-2 flex gap-3 px-0.5 text-[11px]">
              {map.roomUrl && (
                <a
                  href={map.roomUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gold underline"
                >
                  {t.played.faceitRoom}
                </a>
              )}
              {map.demoUrl && (
                <a
                  href={map.demoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gold underline"
                >
                  {t.played.downloadDemo}
                </a>
              )}
            </div>
          )}
          {map?.statsOrigin === "popflash" && (
            <p className="text-dim mb-2 px-0.5 text-[11px]">
              {t.played.historicalStats}
            </p>
          )}
          {(map ? map.lines : result.all).length > 0 ? (
            <Scoreboard lines={map ? map.lines : result.all} />
          ) : (
            <Well className="p-3 text-[11px]">
              <p className="text-dim mb-2">{t.played.noStats}</p>
              {winner && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["A", "B"] as const).map((team) => (
                    <div key={team}>
                      <b className="text-gold">{t.lists.team(team)}</b>
                      <p className="text-text">
                        {(team === "A" ? winner.teamA : winner.teamB).map(
                          (player, index) => (
                            <React.Fragment key={player.steamId}>
                              {index > 0 && ", "}
                              <PlayerProfileName player={player} />
                            </React.Fragment>
                          ),
                        )}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Well>
          )}
        </div>
        {map?.demo && (
          <div
            hidden={!roundsSelected}
            role="tabpanel"
            aria-label={t.demo.roundsTab(map.demo.rounds.length)}
          >
            <DemoRoundStrip
              rounds={map.demo.rounds}
              playerName={(steamId) => mix.nameOf(steamId)}
            />
          </div>
        )}
        {map?.editable && map.id && data.viewerIsAdmin && !data.showcase && (
          <CorrectResult
            key={`correct-${map.id}-${map.a}-${map.b}-${map.mapName ?? ""}`}
            mixId={data.mix.id}
            map={{ ...map, id: map.id }}
          />
        )}
        {map?.demo && map.id && data.viewerIsAdmin && !data.showcase && (
          <DemoDetach key={`detach-${map.id}`} matchId={map.id} />
        )}
        {map && map.id && map.teams && !map.demo && viewerCanAttachDemo && (
          <DemoAttachment
            key={map.id}
            matchId={map.id}
            mapName={map.mapName ?? null}
            mapLabel={map.map}
            scoreA={map.a}
            scoreB={map.b}
            players={[
              ...map.teams.A.map((steamId) => ({
                steamId,
                team: "A" as const,
                name: mix.nameOf(steamId),
              })),
              ...map.teams.B.map((steamId) => ({
                steamId,
                team: "B" as const,
                name: mix.nameOf(steamId),
              })),
            ]}
            viewerCanAttach={viewerCanAttachDemo}
          />
        )}
      </div>
      {!!data.result.awards?.length && (
        <Well className="mt-2">
          <ListHead>{t.played.awardsTitle}</ListHead>
          <div className="grid sm:grid-cols-2">
            {data.result.awards.map((award) => {
              const [title, defaultUnit] = t.played.awardLabels[award.key];
              const unit =
                award.key === "selfDestruct" && award.metric
                  ? t.played.awardUnits[
                      award.metric === "damage" ? "selfDamage" : "suicides"
                    ]
                  : defaultUnit;
              const player = data.players.find(
                (item) => item.steamId === award.steamId,
              );
              const rate = [
                "cannonFodder",
                "pacifist",
                "assistKing",
                "tourist",
              ].includes(award.key);
              const percent = [
                "kamikaze",
                "flashBangWhiff",
                "scopeAddict",
                "baitMaster",
              ].includes(award.key);
              return (
                <div
                  key={award.key}
                  className="border-row border-b px-2 py-1.5"
                >
                  <b className="text-gold block">{title}</b>
                  <span className="text-text">
                    {player ? (
                      <PlayerProfileName player={player} />
                    ) : (
                      award.steamId
                    )}
                  </span>
                  <span className="text-dim">
                    {" "}
                    ·{" "}
                    {percent
                      ? (award.value * 100).toFixed(1)
                      : rate
                        ? award.value.toFixed(2)
                        : award.value.toFixed(0)}{" "}
                    {unit}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-dim px-2 py-1 text-[10px]">
            {t.played.awardsNote}
          </p>
        </Well>
      )}
      {data.viewerIsAdmin &&
        !data.showcase &&
        !data.archiveSource &&
        data.result.source === "manual" &&
        data.result.maps.length > 0 &&
        data.result.maps.every((item) => !item.statsOrigin) && (
          <Well className="mt-2 p-2">
            <FaceitImportPanel mixId={data.mix.id} enrich />
          </Well>
        )}
    </div>
  );
}

/** Admin fix for a typo in one typed-in map score; closed once FACEIT or a demo adds stats. */
function CorrectResult({
  mixId,
  map,
}: {
  mixId: string;
  map: { id: string; mapName?: string | null; a: number; b: number };
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [values, setValues] = React.useState({
    mapName: map.mapName ?? "",
    scoreA: String(map.a),
    scoreB: String(map.b),
  });
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const field = (key: keyof typeof values) => ({
    value: values[key],
    disabled: pending,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setValues((current) => ({ ...current, [key]: event.target.value })),
  });
  const save = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await correctManualResult(mixId, map.id, {
        mapName: values.mapName,
        scoreA: Number(values.scoreA),
        scoreB: Number(values.scoreB),
      });
      if (result && "error" in result) {
        setError(t.lobby.errors[result.error]);
        if (result.error === "stale") router.refresh();
      } else {
        setOpen(false);
        router.refresh();
      }
    } catch {
      setError(t.lobby.errors.failed);
    } finally {
      setPending(false);
    }
  };
  if (!open)
    return (
      <VButton
        type="button"
        className="mt-2 px-2 py-1.5 text-[11px]"
        onClick={() => setOpen(true)}
      >
        {t.admin.correctResult}
      </VButton>
    );
  return (
    <Well className="mt-2 p-2 text-[11px]">
      <form
        className="flex flex-wrap items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label>
          <span className="text-dim mb-0.5 block">{t.admin.mapNameLabel}</span>
          <input
            className="sunk text-text w-32 px-2 py-1.5"
            maxLength={60}
            {...field("mapName")}
          />
        </label>
        {(["scoreA", "scoreB"] as const).map((team) => (
          <label key={team}>
            <span className="text-dim mb-0.5 block">
              {team === "scoreA" ? t.admin.teamA : t.admin.teamB}
            </span>
            <input
              type="number"
              min={0}
              max={32767}
              required
              className="sunk text-text w-16 px-2 py-1.5"
              {...field(team)}
            />
          </label>
        ))}
        <VButton primary type="submit" disabled={pending}>
          {pending ? t.loading.working : t.admin.saveCorrection}
        </VButton>
        <VButton
          type="button"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          {t.demo.cancel}
        </VButton>
      </form>
      <p className="text-dim mt-1.5">{t.admin.correctHint}</p>
      {error && (
        <p role="alert" className="text-alert mt-1.5">
          {error}
        </p>
      )}
    </Well>
  );
}

/** Original schematic card, deliberately not a claimed game map overview. */
function MapArtwork({ name }: { name: string }) {
  const shift =
    [...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 3;
  return (
    <svg
      viewBox="0 0 96 56"
      role="img"
      aria-label={name}
      className="border-lo bg-well h-14 w-24 shrink-0 border"
    >
      <path
        d={
          [
            "M5 14h34v11h16V7h35v27H66v16H8V37h23V27H5z",
            "M8 6h28v16h16V8h34v18H66v13h20v11H42V36H8z",
            "M6 8h23v15h19V7h40v13H67v16h21v13H7V35h28V26H6z",
          ][shift]
        }
        fill="var(--vg-row)"
        stroke="var(--vg-hi)"
        strokeWidth="1"
      />
      <path
        d="M19 15L49 29L76 18M49 29L71 43"
        fill="none"
        stroke="var(--vg-dim)"
        strokeDasharray="3 3"
      />
      <circle cx="19" cy="15" r="3" fill="var(--vg-gold)" />
      <circle cx="71" cy="43" r="3" fill="var(--vg-gold)" />
    </svg>
  );
}

function Scoreboard({ lines }: { lines: Line[] }) {
  const t = useT();
  const tableId = React.useId();
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const best = Math.max(...lines.map((line) => line.rating));
  const hasKast = lines.some(
    (line) => line.demo?.kastPercent != null || line.kast != null,
  );
  const columns = hasKast ? 7 : 6;
  const cell = "px-1 py-2 text-right";
  return (
    <div className="grid items-start gap-2 lg:grid-cols-2">
      {(["A", "B"] as const).map((team) => (
        <Well key={team} className="overflow-x-auto p-0">
          <table
            className="w-full min-w-[320px] table-fixed text-[11px] tabular-nums"
            aria-label={`${t.played.scoreboardFor} ${t.lists.team(team)}`}
          >
            <colgroup>
              <col />
              <col className="w-6" />
              <col className="w-6" />
              <col className="w-6" />
              <col className="w-9" />
              {hasKast && <col className="w-12" />}
              <col className="w-11" />
            </colgroup>
            <thead className="border-lo bg-window text-dim border-b text-[10px]">
              <tr>
                <th scope="col" className="px-2 py-2 text-left font-normal">
                  {t.lists.player}
                </th>
                <th
                  scope="col"
                  className={cell}
                  title={t.demo.statTitles.kills}
                >
                  K
                </th>
                <th
                  scope="col"
                  className={cell}
                  title={t.demo.statTitles.assists}
                >
                  A
                </th>
                <th
                  scope="col"
                  className={cell}
                  title={t.demo.statTitles.deaths}
                >
                  D
                </th>
                <th scope="col" className={cell} title={t.demo.statTitles.adr}>
                  ADR
                </th>
                {hasKast && (
                  <th
                    scope="col"
                    className={cell}
                    title={t.demo.statTitles.kast}
                  >
                    KAST
                  </th>
                )}
                <th scope="col" className={cell} title={t.played.mr}>
                  MR
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={columns}
                  className="border-lo bg-window text-gold border-y px-2 py-1.5 text-left font-bold"
                >
                  {t.lists.team(team)}
                </th>
              </tr>
              {lines
                .filter((line) => line.team === team)
                .sort((a, b) => b.rating - a.rating)
                .map((line) => {
                  const detail = line.demo ?? null;
                  const open = expanded === line.player.steamId;
                  const detailId = `${tableId}-${line.player.steamId}`;
                  const kast = detail?.kastPercent ?? line.kast ?? null;
                  return (
                    <React.Fragment key={line.player.steamId}>
                      <tr
                        className={cn(
                          "border-row hover:bg-hover border-b",
                          line.rating === best && "bg-row",
                          open && "bg-sheet",
                        )}
                      >
                        <th
                          scope="row"
                          className="px-1 py-1 text-left font-normal"
                        >
                          <span
                            className="flex min-w-0 items-center gap-1"
                            title={line.player.name}
                          >
                            {detail ? (
                              <button
                                type="button"
                                aria-label={t.demo.details.playerDetailsFor(
                                  line.player.name,
                                )}
                                aria-expanded={open}
                                aria-controls={detailId}
                                onClick={() =>
                                  setExpanded(open ? null : line.player.steamId)
                                }
                                className="text-gold hover:bg-sheet focus-visible:outline-gold inline-flex size-8 shrink-0 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
                              >
                                <ChevronRight
                                  size={14}
                                  aria-hidden
                                  className={open ? "rotate-90" : ""}
                                />
                              </button>
                            ) : (
                              <span className="inline-flex">
                                <Avatar player={line.player} size={16} />
                              </span>
                            )}
                            <PlayerProfileName player={line.player} />
                          </span>
                        </th>
                        <td className={cell}>{line.k}</td>
                        <td className={cn(cell, "text-dim")}>{line.a}</td>
                        <td className={cell}>{line.d}</td>
                        <td className={cell}>{line.adr.toFixed(0)}</td>
                        {hasKast && (
                          <td className={cell}>
                            {kast === null ? "—" : `${kast.toFixed(1)}%`}
                          </td>
                        )}
                        <td
                          className={cn(
                            cell,
                            "font-bold",
                            line.rating >= 1 ? "text-gold" : "text-text",
                          )}
                        >
                          {line.rating.toFixed(2)}
                        </td>
                      </tr>
                      {detail && (
                        <tr hidden={!open}>
                          <td
                            colSpan={columns}
                            className="border-row bg-well border-b px-3 py-3"
                          >
                            <div
                              id={detailId}
                              role="region"
                              aria-label={t.demo.details.playerDetailsFor(
                                line.player.name,
                              )}
                            >
                              <DemoPlayerDetails
                                stats={detail}
                                playerName={line.player.name}
                              />
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
            </tbody>
          </table>
        </Well>
      ))}
    </div>
  );
}

function Quip({ state }: { state: MixState }) {
  const { data, result, waitingFor, skill } = useMix();
  const t = useT();
  const situational = resultQuip(data.result.maps);
  const text = {
    lobby: t.quips.lobby,
    balancing: t.quips.balancing,
    voting: data.showcase
      ? t.quips.voting(waitingFor.name)
      : t.quips.votingOpen,
    locked: t.quips.locked,
    played: situational
      ? t.quips[situational]
      : data.archiveSource
        ? ""
        : playedQuip(result.all, skill, t),
  }[state];
  if (!text) return null;
  return (
    <p className="text-dim mt-2 px-2 text-center text-[11px] italic">{text}</p>
  );
}

/**
 * One line about the evening, picked from what happened. "Carried" only when the best player was
 * not one of the three strongest on paper; more lines come with the awards (M2-8).
 */
function playedQuip(
  all: Line[],
  skill: (p: Player) => number,
  t: Dict,
): string {
  if (all.length === 0) return "";
  const byRating = [...all].sort((a, b) => b.rating - a.rating);
  const bySkill = [...all].sort((a, b) => skill(b.player) - skill(a.player));
  const mvp = byRating[0];
  const worst = byRating[byRating.length - 1];
  const paperRank = bySkill.findIndex((l) => l === mvp) + 1;
  if (paperRank > 3) return t.quips.carried(mvp.player.name);
  if (bySkill.slice(0, 3).includes(worst))
    return t.quips.paper(mvp.player.name, worst.player.name);
  return t.quips.boring(mvp.player.name);
}

/** The showcase shows exactly the bars a real mix has; the buttons are inert there. */
function ShowcaseActionBar({
  state,
  variantNo,
}: {
  state: MixState;
  variantNo: number;
}) {
  const { myVote } = useMix();
  const t = useT();
  if (state === "played" || state === "balancing") return null;
  return (
    <ActionBar>
      <VButton
        primary
        className="flex flex-1 items-center justify-center gap-1.5"
        disabled={state === "voting" && myVote === variantNo}
      >
        {state === "lobby" ? (
          t.actions.join
        ) : state === "locked" ? (
          <>
            {t.actions.faceitClub}
            <ExternalLink className="size-3.5" aria-hidden />
          </>
        ) : myVote === variantNo ? (
          t.actions.yourVote(variantNo)
        ) : myVote === null ? (
          t.actions.vote(variantNo)
        ) : (
          t.actions.moveVote(variantNo)
        )}
      </VButton>
    </ActionBar>
  );
}
