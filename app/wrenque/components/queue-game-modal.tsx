"use client";

import { useEffect, useMemo, useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import PlayerSelect from "@/app/wrenque/components/player-select";
import { useNow } from "@/app/wrenque/hooks/use-now";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import type { Player, QueuedGame } from "@/app/wrenque/lib/store";
import type { PlayerOption } from "@/app/wrenque/lib/waiting";
import { buildPlayerOptions } from "@/app/wrenque/lib/waiting";
import { generateAutoFill, type AutoFillFilters } from "@/app/wrenque/lib/autofill";

function initialTeamSlots(game: QueuedGame | undefined, team: "A" | "B"): string[] {
  if (!game) return ["", ""];
  const assigned = team === "A" ? game.teamA : game.teamB;
  const vacancies = game.repair?.vacancies ?? [];
  return ([0, 1] as const).map((slot) => {
    if (vacancies.some((vacancy) => vacancy.team === team && vacancy.index === slot)) return "";
    const compactIndex = ([0, 1] as const).filter((index) => index < slot
      && !vacancies.some((vacancy) => vacancy.team === team && vacancy.index === index)).length;
    return assigned[compactIndex] ?? "";
  });
}

export default function QueueGameModal({
  game,
  onClose,
}: {
  game?: QueuedGame;
  onClose: () => void;
}) {
  const {
    state,
    getActiveSession,
    getQueueEligiblePlayerIds,
    orderPlayerIdsByWaitingQueue,
    addQueuedGame,
    editQueuedGame,
  } = useWrenQue();
  const session = getActiveSession(state);
  const editing = game !== undefined;

  const [teamA, setTeamA] = useState<string[]>(() => initialTeamSlots(game, "A"));
  const [teamB, setTeamB] = useState<string[]>(() => initialTeamSlots(game, "B"));
  const [error, setError] = useState<string | null>(null);
  const [autoFillLockMode, setAutoFillLockMode] = useState<boolean | null>(null);
  const [filters, setFilters] = useState<AutoFillFilters>({
    beginner: true,
    novice: true,
    "high-novice": true,
    "lower-intermediate": true,
    "advanced-intermediate": true,
    advanced: true,
    ranked: true,
  });

  useEffect(() => {
    if (autoFillLockMode === null || !session || autoFillLockMode === (session.lockInPartnersEnabled === true)) return;
    // Discard Auto Fill selections made under the previous mode after React
    // commits the externally synchronized session update.
    const timeout = window.setTimeout(() => {
      setTeamA(["", ""]);
      setTeamB(["", ""]);
      setAutoFillLockMode(null);
      setError(null);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [autoFillLockMode, session?.lockInPartnersEnabled, session]);

  /* Eligible = checked in, not playing, not reserved by a different queued
     game. While editing, the edited game's own four players are exempted so
     saving a valid game is always possible (spec §24). Ordering follows the
     authoritative Waiting Queue so the dropdown matches it exactly. */
  const eligible = useMemo(() => {
    if (!session) return [];
    const eligibleIds = getQueueEligiblePlayerIds(
      session,
      editing ? game!.id : undefined,
    );
    const byId = new Map(state.players.map((player) => [player.id, player]));
    return orderPlayerIdsByWaitingQueue(session, eligibleIds)
      .map((id) => byId.get(id))
      .filter((player): player is Player => player !== undefined);
  }, [
    state.players,
    session,
    getQueueEligiblePlayerIds,
    orderPlayerIdsByWaitingQueue,
    editing,
    game,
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
    if (autoFillLockMode !== null && session && autoFillLockMode !== (session.lockInPartnersEnabled === true)) {
      setTeamA(["", ""]);
      setTeamB(["", ""]);
      setAutoFillLockMode(null);
      setError("The matchmaking mode changed. Review or regenerate the player selection before saving.");
      return;
    }
    if (!isValidSelection) return;
    const input = {
      teamA: [teamA[0]!, teamA[1]!],
      teamB: [teamB[0]!, teamB[1]!],
      ranked: filters.ranked,
    };
    const result = editing
      ? editQueuedGame(game!.id, input)
      : addQueuedGame(input);
    if (result.ok) {
      onClose();
    } else {
      setError(result.error);
    }
  }

  const notEnough = eligible.length < 4;

  return (
    <Modal
      title={editing ? "Edit game" : "Add game"}
      onClose={onClose}
      widthClassName="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {!editing ? (
          <div className="space-y-3 rounded-lg border border-wq-border bg-wq-surface-soft p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {([
                  ["beginner", "Beginner"],
                  ["novice", "Novice"],
                  ["high-novice", "High Novice"],
                  ["lower-intermediate", "Lower Intermediate"],
                  ["advanced-intermediate", "Advanced Intermediate"],
                  ["advanced", "Advanced"],
                ] as const).map(([tier, label]) => (
                  <label key={tier} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={filters[tier]}
                      onChange={(event) => setFilters({ ...filters, [tier]: event.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filters.ranked} onChange={(e)=>setFilters({...filters, ranked:e.target.checked})}/> Ranked Queue</label>
            </div>
            <div>
              <button type="button" className="wq-btn wq-btn-soft" onClick={() => {
                const res = generateAutoFill(state, session!, {...filters});
                if('error' in res){ setError(res.error); return; }
                setError(null);
                setAutoFillLockMode(session!.lockInPartnersEnabled === true);
                setTeamA([res.teamA[0]!, res.teamA[1]!]);
                setTeamB([res.teamB[0]!, res.teamB[1]!]);
                setFilters((f) => ({ ...f, ranked: res.ranked }));
              }}>Auto Fill</button>
            </div>
          </div>
        ) : null}
        {notEnough ? (
          <p
            role="status"
            className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2.5 text-sm leading-5 text-wq-ink-soft"
          >
            {editing ? "Not enough available players to complete this game." : "Not enough available players."}
            <span className="mt-0.5 block">
              You need{" "}
              <span className="font-semibold text-wq-ink">
                4 available players
              </span>{" "}
              to create a game.
            </span>
          </p>
        ) : (
          <p className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2.5 text-sm leading-5 text-wq-ink-soft">
            Pick <span className="font-semibold text-wq-ink">4 players</span>{" "}
            to split into two teams. Players on a court or already scheduled in
            another game are hidden.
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
            {editing ? "Save changes" : "Add game"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
