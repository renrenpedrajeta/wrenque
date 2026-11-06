"use client";

import { useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import type { QueuedGame } from "@/app/wrenque/lib/store";

export default function StartQueuedGameModal({
  game,
  onClose,
}: {
  game: QueuedGame;
  onClose: () => void;
}) {
  const { state, getActiveSession, getPlayer, startQueuedGame, getKingQueenAvailableCourts, markKingQueenAssignmentFailed } =
    useWrenQue();
  const session = getActiveSession(state);
  const [courtId, setCourtId] = useState<string>(game.courtId ?? "");
  const [error, setError] = useState<string | null>(null);

  const available = session
    ? getKingQueenAvailableCourts(session, game.kingQueenAssignmentId)
    : [];
  /* Preselect the first available court (spec §12: when only one is free,
     preselect it; with several, an explicit default still saves a click). */
  const selected = available.some((court) => court.id === courtId)
    ? courtId
    : available[0]?.id || "";
  const allBusy = available.length === 0;

  if (!KING_QUEEN_AVAILABLE && game.kingQueenAssignmentId) return null;

  function teamNames(ids: string[]) {
    return ids
      .map((id) => {
        const player = getPlayer(state, id);
        return player ? player.name : "—";
      })
      .join(" / ");
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    const result = startQueuedGame(game.id, selected);
    if (result.ok) {
      onClose();
    } else {
      markKingQueenAssignmentFailed(game.id, result.error);
      setError(result.error);
    }
  }

  return (
    <Modal title="Start game" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-wq-border bg-wq-surface-soft px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-wq-ink">
              {teamNames(game.teamA)}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[#eceef5] px-2 py-0.5 text-xs font-bold tracking-wider text-wq-ink-soft">
            VS
          </span>
          <div className="min-w-0 flex-1 text-right">
            <p className="truncate text-sm font-semibold text-wq-ink">
              {teamNames(game.teamB)}
            </p>
          </div>
        </div>

        {allBusy ? (
          <p
            role="status"
            className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2.5 text-sm leading-5 text-wq-ink-soft"
          >
            All courts are currently occupied.
            <span className="mt-0.5 block">
              The game will remain in the queue.
            </span>
          </p>
        ) : (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-wq-ink-mute">
              Court
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {available.map((court) => (
                <label
                  key={court.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                    selected === court.id
                      ? "border-wq-purple bg-wq-purple-soft text-wq-ink"
                      : "border-wq-border text-wq-ink-soft hover:border-wq-border-strong hover:text-wq-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name="court"
                    value={court.id}
                    checked={selected === court.id}
                    onChange={() => setCourtId(court.id)}
                    className="h-4 w-4 accent-[#6c4cf1]"
                  />
                  {court.name}
                </label>
              ))}
            </div>
          </div>
        )}

        {error ? (
          <p role="alert" className="text-sm font-medium text-[#b2450a]">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
          <button type="button" className="wq-btn wq-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="wq-btn wq-btn-primary"
            disabled={allBusy || !selected}
          >
            Start game
          </button>
        </div>
      </form>
    </Modal>
  );
}
