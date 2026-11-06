"use client";

import { useMemo, useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import PlayerSelect from "@/app/wrenque/components/player-select";
import { useNow } from "@/app/wrenque/hooks/use-now";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import type { CourtInfo, Player } from "@/app/wrenque/lib/store";
import type { PlayerOption } from "@/app/wrenque/lib/waiting";
import { buildPlayerOptions } from "@/app/wrenque/lib/waiting";

export default function StartGameModal({
  court,
  onClose,
}: {
  court: CourtInfo;
  onClose: () => void;
}) {
  const {
    state,
    getActiveSession,
    getQueueEligiblePlayerIds,
    orderPlayerIdsByWaitingQueue,
    startGame,
  } = useWrenQue();
  const session = getActiveSession(state);

  const [teamA, setTeamA] = useState<string[]>(["", ""]);
  const [teamB, setTeamB] = useState<string[]>(["", ""]);
  const [error, setError] = useState<string | null>(null);

  /* Checked in and not already on a court, ordered by the same authoritative
     Waiting Queue source used by the Add Game dropdown. */
  const eligible = useMemo(() => {
    if (!session) return [];
    const eligibleIds = getQueueEligiblePlayerIds(session);
    const byId = new Map(state.players.map((player) => [player.id, player]));
    return orderPlayerIdsByWaitingQueue(session, eligibleIds)
      .map((id) => byId.get(id))
      .filter((player): player is Player => player !== undefined);
  }, [
    state.players,
    session,
    getQueueEligiblePlayerIds,
    orderPlayerIdsByWaitingQueue,
  ]);

  /* A one-second clock keeps an open dropdown's Waiting Time column live; the
     modal only mounts while it is open, so the interval never lingers. */
  const now = useNow(true);
  const eligibleOptions = useMemo(
    () => buildPlayerOptions(state, session, eligible, now),
    [state, session, eligible, now],
  );

  const picked = [...teamA, ...teamB].filter(Boolean);
  const isValidSelection =
    eligible.length >= 4 &&
    teamA.every(Boolean) &&
    teamB.every(Boolean) &&
    new Set(picked).size === 4;

  function handleSlot(slot: "a1" | "a2" | "b1" | "b2", playerId: string) {
    setError(null);
    if (slot === "a1") setTeamA([playerId, teamA[1] ?? ""]);
    if (slot === "a2") setTeamA([teamA[0] ?? "", playerId]);
    if (slot === "b1") setTeamB([playerId, teamB[1] ?? ""]);
    if (slot === "b2") setTeamB([teamB[0] ?? "", playerId]);
  }

  /* Options for one slot: every eligible player except those already picked
     into the other three slots (which naturally prevents duplicates). */
  function optionsFor(slot: "a1" | "a2" | "b1" | "b2"): PlayerOption[] {
    const others =
      slot === "a1"
        ? [teamA[1], teamB[0], teamB[1]]
        : slot === "a2"
          ? [teamA[0], teamB[0], teamB[1]]
          : slot === "b1"
            ? [teamA[0], teamA[1], teamB[1]]
            : [teamA[0], teamA[1], teamB[0]];
    return eligibleOptions.filter((player) => !others.includes(player.id));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!isValidSelection) return;
    const result = startGame({
      courtId: court.id,
      teamA: [teamA[0]!, teamA[1]!],
      teamB: [teamB[0]!, teamB[1]!],
    });
    if (result.ok) {
      onClose();
    } else {
      setError(result.error);
    }
  }

  const notEnough = eligible.length < 4;

  return (
    <Modal
      title={`Start game — ${court.name}`}
      onClose={onClose}
      widthClassName="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {notEnough ? (
          <p
            role="status"
            className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2.5 text-sm leading-5 text-wq-ink-soft"
          >
            Not enough available players — at least{" "}
            <span className="font-semibold text-wq-ink">4 checked-in players</span>{" "}
            who aren&apos;t already on a court are needed to start a doubles
            game.
          </p>
        ) : (
          <p className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2.5 text-sm leading-5 text-wq-ink-soft">
            Pick <span className="font-semibold text-wq-ink">4 ready players</span>{" "}
            to split into two teams. Players already on a court are hidden.
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-[#9fc7ad] bg-wq-green-soft/40 p-3">
            <p className="text-sm font-semibold text-[#32754e]">Team A</p>
            <PlayerSelect
              label="Team A · player 1"
              value={teamA[0] ?? ""}
              options={optionsFor("a1")}
              onPick={(playerId) => handleSlot("a1", playerId)}
            />
            <PlayerSelect
              label="Team A · player 2"
              value={teamA[1] ?? ""}
              options={optionsFor("a2")}
              onPick={(playerId) => handleSlot("a2", playerId)}
            />
          </div>

          <div className="space-y-3 rounded-xl border border-[#e3c98f] bg-wq-mustard-soft/50 p-3">
            <p className="text-sm font-semibold text-[#bd8c2f]">Team B</p>
            <PlayerSelect
              label="Team B · player 1"
              value={teamB[0] ?? ""}
              options={optionsFor("b1")}
              onPick={(playerId) => handleSlot("b1", playerId)}
            />
            <PlayerSelect
              label="Team B · player 2"
              value={teamB[1] ?? ""}
              options={optionsFor("b2")}
              onPick={(playerId) => handleSlot("b2", playerId)}
            />
          </div>
        </div>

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
            disabled={!isValidSelection}
          >
            Start game
          </button>
        </div>
      </form>
    </Modal>
  );
}
