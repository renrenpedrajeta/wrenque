"use client";

import { useEffect, useRef, useState } from "react";

import {
  ChevronDownIcon,
  ChevronUpIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  ScreenShareIcon,
  XIcon,
} from "@/app/wrenque/components/icons";
import QueueGameModal from "@/app/wrenque/components/queue-game-modal";
import QueueAutoFix from "@/app/wrenque/components/queue-auto-fix";
import StartQueuedGameModal from "@/app/wrenque/components/start-queued-game-modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import RemoveIconButton from "@/app/wrenque/components/remove-icon-button";

const DISPLAY_PATH = "/wrenque/display/game-queue";
const DISPLAY_WINDOW_NAME = "wrenque-game-queue-display";
import type { QueuedGame } from "@/app/wrenque/lib/store";

type QueueModalState =
  | { kind: "add" }
  | { kind: "edit"; game: QueuedGame }
  | { kind: "start"; game: QueuedGame }
  | null;

function TeamSide({
  label,
  playerIds,
  state,
  getPlayer,
  onRemovePlayer,
  vacancies = [],
}: {
  label: string;
  playerIds: string[];
  state: ReturnType<typeof useWrenQue>["state"];
  getPlayer: ReturnType<typeof useWrenQue>["getPlayer"];
  onRemovePlayer?: (playerId: string) => void;
  vacancies?: Array<{ team: "A" | "B"; index: 0 | 1 }>;
}) {
  const side = label === "Team A" ? "A" : "B";
  const playerForSlot = (slot: 0 | 1) => {
    if (vacancies.some((vacancy) => vacancy.team === side && vacancy.index === slot)) return undefined;
    const arrayIndex = ([0, 1] as const).filter((index) => index < slot && !vacancies.some((vacancy) => vacancy.team === side && vacancy.index === index)).length;
    return playerIds[arrayIndex];
  };
  return (
    <div className="queue-team" aria-label={label}>
      {([0, 1] as const).map((index) => {
        const playerId = playerForSlot(index);
        if (!playerId) return <em key={index} className="text-sm text-wq-ink-mute">Open slot</em>;
        const name = getPlayer(state, playerId)?.name ?? "Unknown player";
        return (
          <span key={playerId} className="queue-player">
            <span>{name}</span>
            {onRemovePlayer && <RemoveIconButton label={`Remove ${name} from ${label}`} title="Remove from game" onClick={() => onRemovePlayer(playerId)} />}
          </span>
        );
      })}
    </div>
  );
}

function QueuedGameRow({
  game,
  position,
  total,
  onEdit,
  onStart,
  onRemove,
  onRemoveReservedPlayer,
  onRemoveFromGame,
  onMove,
}: {
  game: QueuedGame;
  position: number;
  total: number;
  onEdit: () => void;
  onStart: () => void;
  onRemove: () => void;
  onRemoveReservedPlayer: (playerId: string) => void;
  onRemoveFromGame: (playerId: string) => { ok: true } | { ok: false; error: string };
  onMove: (direction: "up" | "down") => void;
}) {
  const { state, getPlayer, getActiveSession } = useWrenQue();
  const [removalCandidateId, setRemovalCandidateId] = useState("");
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const session = getActiveSession(state);
  const linkedAssignment = game.kingQueenAssignmentId
    ? session?.kingQueenAssignments?.find((item) => item.id === game.kingQueenAssignmentId)
    : undefined;
  const [expanded, setExpanded] = useState(false);
  const first = position === 0;
  const last = position === total - 1;
  const pausedKingQueenGame = !KING_QUEEN_AVAILABLE && !!game.kingQueenAssignmentId;
  const canRemoveReservedPlayer = !pausedKingQueenGame && !!linkedAssignment?.queuedGameId
    && ["reserved", "failed"].includes(linkedAssignment.status);

  function removePlayer(playerId: string) {
    const result = onRemoveFromGame(playerId);
    setRemovalError(result.ok ? "" : result.error);
  }

  return (
    <tbody>
      <tr className="queue-match">
        <th scope="row" aria-label={`Game ${position + 1}`}>{position + 1}</th>
        {(["Team A", "vs", "Team B"] as const).map((label) => label === "vs"
          ? <td key={label} className="queue-versus">vs</td>
          : <td key={label}><TeamSide label={label} playerIds={label === "Team A" ? game.teamA : game.teamB}
              state={state} getPlayer={getPlayer} vacancies={game.repair?.vacancies}
              onRemovePlayer={game.kingQueenAssignmentId ? undefined : removePlayer} /></td>
        )}
        <td className="queue-actions"><div>
          <button type="button" className="wq-btn wq-btn-primary" disabled={pausedKingQueenGame || !!game.repair}
            title={game.repair ? "Start unavailable until four players are assigned." : undefined} onClick={onStart}>
            {game.repair ? "Incomplete" : linkedAssignment?.status === "failed" ? "Retry assignment" : "Start"}
          </button>
          <button type="button" className="wq-btn wq-btn-ghost" aria-label={`Actions for game ${position + 1}`}
            aria-expanded={expanded} aria-controls={`queue-tools-${game.id}`} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronUpIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
          </button>
        </div></td>
      </tr>
      {game.kingQueenAssignmentId && <tr><td colSpan={5} className="px-3 text-sm">King &amp; Queen · Court {game.courtId?.replace("court-", "") ?? "—"}</td></tr>}
      {removalError && <tr><td colSpan={5} role="alert" className="px-3 text-sm text-red-700">{removalError}</td></tr>}
      <tr id={`queue-tools-${game.id}`} hidden={!expanded}><td colSpan={5}>
        <div className="queue-tools">
          {!game.kingQueenAssignmentId && <button type="button" className="wq-btn wq-btn-ghost" onClick={onEdit}><PencilIcon className="size-4" />Edit</button>}
          <button type="button" className="wq-btn wq-btn-ghost" disabled={first || pausedKingQueenGame} onClick={() => onMove("up")}>Move up</button>
          <button type="button" className="wq-btn wq-btn-ghost" disabled={last || pausedKingQueenGame} onClick={() => onMove("down")}>Move down</button>
          <button type="button" className="wq-btn wq-btn-ghost" disabled={pausedKingQueenGame} onClick={onRemove}>Remove game</button>
        </div>
      {canRemoveReservedPlayer && linkedAssignment ? (
        <div className="border-t border-wq-border px-4 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-52 flex-1 flex-col gap-1 text-xs font-semibold text-wq-ink-soft" htmlFor={`remove-kq-reserved-${game.id}`}>
              Remove a player from this King &amp; Queen reservation
              <select id={`remove-kq-reserved-${game.id}`} className="rounded-lg border border-wq-border bg-white px-3 py-2 text-sm font-normal text-wq-ink" value={removalCandidateId} onChange={(event) => { setRemovalCandidateId(event.target.value); setConfirmRemoval(false); }}>
                <option value="">Select a player</option>
                {linkedAssignment.selectedPlayerIds.map((playerId) => <option key={playerId} value={playerId}>{getPlayer(state, playerId)?.name ?? "Unknown player"}</option>)}
              </select>
            </label>
            <button type="button" className="wq-btn wq-btn-ghost" disabled={!removalCandidateId} onClick={() => setConfirmRemoval(true)}>Review removal</button>
          </div>
          {confirmRemoval && removalCandidateId ? (
            <div role="alertdialog" aria-label="Confirm King and Queen reservation player removal" className="mt-3 rounded-lg border border-[#ead6b4] bg-[#fffaf0] p-3">
              <p className="text-sm text-wq-ink">This cancels the reservation. {getPlayer(state, removalCandidateId)?.name ?? "This player"} will return to the end of Main Waiting Queue; the other three players will return to the end of King &amp; Queen Waiting Queue. The canceled assignment remains in history.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="wq-btn wq-btn-primary" onClick={() => { onRemoveReservedPlayer(removalCandidateId); setRemovalCandidateId(""); setConfirmRemoval(false); }}>Cancel reservation and remove player</button>
                <button type="button" className="wq-btn wq-btn-ghost" onClick={() => setConfirmRemoval(false)}>Keep reservation</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      </td></tr>
    </tbody>
  );
}

export default function GameQueue() {
  const {
    state,
    getActiveSession,
    getQueuedGames,
    moveQueuedGame,
    removeQueuedGame,
    removeQueuedPlayerFromGame,
    removeKingQueenReservedPlayer,
  } = useWrenQue();
  const [modal, setModal] = useState<QueueModalState>(null);

  const [shared, setShared] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const shareWindowRef = useRef<Window | null>(null);

  /* While a display window is open, watch for it being closed from the other
     side (or crashing) and drop the sharing state so the admin always sees the
     truth. This checks the window handle only — queue data is never polled. */
  useEffect(() => {
    if (!shared) return;
    const timer = window.setInterval(() => {
      const win = shareWindowRef.current;
      if (!win || win.closed) setShared(false);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [shared]);

  const session = getActiveSession(state);
  if (!session) return null;

  function openDisplay() {
    setShareError(null);
    const opened = window.open(DISPLAY_PATH, DISPLAY_WINDOW_NAME);
    if (!opened) {
      setShared(false);
      setShareError(
        "The display window was blocked. Allow pop-ups for this site, then try again.",
      );
      return;
    }
    shareWindowRef.current = opened;
    setShared(true);
  }

  function stopSharing() {
    const win = shareWindowRef.current;
    if (win && !win.closed) win.close();
    shareWindowRef.current = null;
    setShared(false);
    setShareError(null);
  }

  const queuedGames = getQueuedGames(session);
  const count = queuedGames.length;

  return (
    <section
      aria-labelledby="game-queue-title"
      className={`queue-section${shared ? " wq-shared" : ""}`}
    >
      <h2 id="game-queue-title" className="wq-title board-heading">Game queue</h2>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-wq-ink-soft">{count} {count === 1 ? "game" : "games"} queued {shared && <span className="wq-badge wq-badge-live">Live</span>}</span>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <QueueAutoFix />
          {shared ? (
            <button
              type="button"
              className="wq-btn wq-btn-ghost"
              onClick={stopSharing}
            >
              <XIcon className="h-4 w-4" />
              Stop sharing
            </button>
          ) : (
            <button
              type="button"
              className="wq-btn wq-btn-ghost"
              onClick={openDisplay}
              aria-label="Share the game queue to a player-facing screen"
            >
              <ScreenShareIcon className="h-4 w-4" />
              Share to Screen
            </button>
          )}
          <button
            type="button"
            className="wq-btn wq-btn-soft"
            onClick={() => setModal({ kind: "add" })}
          >
            <PlusIcon className="h-4 w-4" />
            Add game
          </button>
        </div>
      </div>

      {shareError ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fbeaea] px-3 py-2 text-sm text-[#b4232a]"
        >
          {shareError}{" "}
          <a
            href={DISPLAY_PATH}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
          >
            Open the display manually
          </a>
          .
        </p>
      ) : null}

      {count === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 border-t border-wq-border py-10 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
            <ListIcon className="h-5 w-5" />
          </span>
          <h3 className="mt-1 text-base font-bold text-wq-ink">
            No games queued yet
          </h3>
          <p className="max-w-[18rem] text-sm leading-relaxed text-wq-ink-soft">
            Add four players to create the next game.
          </p>
        </div>
      ) : (
        <div className="board-panel">
          <table className="queue-board" aria-labelledby="game-queue-title">
            <thead><tr><th scope="col">#</th><th scope="col">Team A</th><th scope="col">vs</th><th scope="col">Team B</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          {queuedGames.map((game, index) => (
            <QueuedGameRow
              key={game.id}
              game={game}
              position={index}
              total={queuedGames.length}
              onEdit={() => setModal({ kind: "edit", game })}
              onStart={() => setModal({ kind: "start", game })}
              onRemove={() => removeQueuedGame(game.id)}
              onRemoveFromGame={(playerId) => removeQueuedPlayerFromGame(game.id, playerId)}
              onRemoveReservedPlayer={(playerId) => removeKingQueenReservedPlayer(game.id, playerId)}
              onMove={(direction) => moveQueuedGame(game.id, direction)}
            />
          ))}
          </table>
        </div>
      )}

      {modal ? (
        modal.kind === "start" ? (
          <StartQueuedGameModal
            key={`start-${modal.game.id}`}
            game={modal.game}
            onClose={() => setModal(null)}
          />
        ) : (
          <QueueGameModal
            key={modal.kind === "edit" ? `edit-${modal.game.id}` : "add"}
            game={modal.kind === "edit" ? modal.game : undefined}
            onClose={() => setModal(null)}
          />
        )
      ) : null}
    </section>
  );
}
