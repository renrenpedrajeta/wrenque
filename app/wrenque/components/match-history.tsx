"use client";

import { useMemo, useState } from "react";

import { ListIcon, PencilIcon, XIcon } from "@/app/wrenque/components/icons";
import Modal from "@/app/wrenque/components/modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import {
  getMatchHistory,
  getMatchOutcome,
  type MatchOutcome,
} from "@/app/wrenque/lib/match-history";
import type { Match } from "@/app/wrenque/lib/store";

type WqState = ReturnType<typeof useWrenQue>["state"];
type GetPlayer = ReturnType<typeof useWrenQue>["getPlayer"];

type HistoryModalState =
  | { kind: "edit"; match: Match }
  | { kind: "void"; match: Match }
  | null;

function playerNames(
  state: WqState,
  getPlayer: GetPlayer,
  ids: string[],
): string {
  return ids.map((id) => getPlayer(state, id)?.name ?? "—").join(" / ");
}

function recordedWinnerLabel(match: Match): string {
  if(match.finalScore && match.winner)return "Team "+match.winner+" · "+match.finalScore.join("–");
  if (match.winner === "A") return "Team A";
  if (match.winner === "B") return "Team B";
  return "Not recorded";
}

function ResultBadge({ outcome }: { outcome: MatchOutcome }) {
  if (outcome === "A") {
    return (
      <span className="wq-badge bg-wq-green-soft text-wq-green-deep">
        Team A won
      </span>
    );
  }
  if (outcome === "B") {
    return (
      <span className="wq-badge bg-wq-mustard-soft text-wq-mustard-deep">
        Team B won
      </span>
    );
  }
  if (outcome === "voided") {
    return <span className="wq-badge wq-badge-idle">Voided</span>;
  }
  return <span className="wq-badge wq-badge-idle">No result</span>;
}

function EditResultModal({
  match,
  onClose,
}: {
  match: Match;
  onClose: () => void;
}) {
  const { state, getPlayer, editMatchResult } = useWrenQue();
  const [winner, setWinner] = useState<"A" | "B">(
    match.winner === "B" ? "B" : "A",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = editMatchResult(match.id, winner);
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.error);
    setBusy(false);
  }

  return (
    <Modal title="Edit match result" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="wq-team wq-team-a p-3">
            <p className="wq-team-label">Team A</p>
            <p className="mt-1 text-sm font-medium text-wq-ink">
              {playerNames(state, getPlayer, match.teamA)}
            </p>
          </div>
          <div className="wq-team wq-team-b p-3">
            <p className="wq-team-label">Team B</p>
            <p className="mt-1 text-sm font-medium text-wq-ink">
              {playerNames(state, getPlayer, match.teamB)}
            </p>
          </div>
        </div>

        <p className="text-sm text-wq-ink-soft">
          Recorded winner:{" "}
          <span className="font-semibold text-wq-ink">
            {recordedWinnerLabel(match)}
          </span>
        </p>

        <fieldset className="space-y-2">
          <legend className="mb-1 block text-xs font-semibold uppercase tracking-wide text-wq-ink-mute">
            Correct winner
          </legend>
          {(["A", "B"] as const).map((side) => (
            <label
              key={side}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                winner === side
                  ? "border-wq-purple bg-[#f8f6ff]"
                  : "border-wq-border hover:bg-[#f8f9fc]"
              }`}
            >
              <input
                type="radio"
                name="match-winner"
                value={side}
                checked={winner === side}
                onChange={() => {
                  setWinner(side);
                  setError(null);
                }}
                className="h-4 w-4 accent-[#6c4cf1]"
              />
              <span className="text-sm font-semibold text-wq-ink">
                Team {side} wins
              </span>
              <span className="ml-auto truncate text-xs text-wq-ink-mute">
                {playerNames(
                  state,
                  getPlayer,
                  side === "A" ? match.teamA : match.teamB,
                )}
              </span>
            </label>
          ))}
        </fieldset>

        {error ? (
          <p role="alert" className="text-sm font-medium text-[#b2450a]">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
          <button
            type="button"
            className="wq-btn wq-btn-ghost"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button type="submit" className="wq-btn wq-btn-primary" disabled={busy}>
            Save result
          </button>
        </div>
      </form>
    </Modal>
  );
}

function VoidMatchModal({
  match,
  onClose,
}: {
  match: Match;
  onClose: () => void;
}) {
  const { state, getPlayer, voidMatch } = useWrenQue();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function handleVoid() {
    if (busy) return;
    setBusy(true);
    const result = voidMatch(match.id);
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.error);
    setBusy(false);
  }

  return (
    <Modal title="Void this match?" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl border border-wq-border bg-wq-surface-soft px-4 py-3 text-sm">
          <p className="text-wq-ink">
            <span className="font-semibold">Team A:</span>{" "}
            <span className="text-wq-ink-soft">
              {playerNames(state, getPlayer, match.teamA)}
            </span>
          </p>
          <p className="mt-0.5 text-wq-ink">
            <span className="font-semibold">Team B:</span>{" "}
            <span className="text-wq-ink-soft">
              {playerNames(state, getPlayer, match.teamB)}
            </span>
          </p>
          <p className="mt-1.5 text-xs text-wq-ink-mute">
            Recorded result: {recordedWinnerLabel(match)}
          </p>
        </div>

        <p className="text-sm leading-relaxed text-wq-ink-soft">
          This match stops counting toward wins, losses, win rate and games
          played. Its historical record is preserved — it is never deleted.
        </p>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2 text-sm font-medium text-wq-ink"
          >
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
          <button
            type="button"
            className="wq-btn wq-btn-ghost"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wq-btn wq-btn-primary"
            onClick={handleVoid}
            disabled={busy}
          >
            Confirm void
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function MatchHistory() {
  const { state, getActiveSession, getCourts, getPlayer } = useWrenQue();
  const session = getActiveSession(state);
  const [modal, setModal] = useState<HistoryModalState>(null);

  const rows = useMemo(() => {
    if (!session) return [];
    const courtNames = new Map(
      getCourts(session).map((court) => [court.id, court.name]),
    );
    return getMatchHistory(session).map((match, index) => ({
      match,
      label: `Match ${index + 1}`,
      courtName: courtNames.get(match.courtId) ?? match.courtId,
      outcome: getMatchOutcome(match),
    }));
  }, [session, getCourts]);

  return (
    <section id="match-history" aria-labelledby="match-history-title">
      <h1 id="match-history-title" className="board-heading">Match history</h1>
      <div className="board-panel">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-wq-purple-soft px-4 py-3">
          <p className="text-sm text-wq-ink-soft">
              Review recorded matches, correct a result, or void a game — the
              record is kept either way.
          </p>
          {rows.length > 0 ? (
            <span className="text-sm text-wq-ink-mute">
              {rows.length} {rows.length === 1 ? "match" : "matches"}
            </span>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 border-t border-wq-border py-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
              <ListIcon className="h-5 w-5" />
            </span>
            <h2 className="mt-1 text-base font-bold text-wq-ink">
              {session ? "No matches recorded yet" : "No active session"}
            </h2>
            <p className="max-w-[22rem] text-sm leading-relaxed text-wq-ink-soft">
              {session ? "Finish a game to record its result. Completed and voided matches appear here." : "Start a session on the dashboard to record match results."}
            </p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse">
              <thead>
                <tr>
                  <th scope="col" className="wq-th w-28">
                    Match
                  </th>
                  <th scope="col" className="wq-th">
                    Team A
                  </th>
                  <th scope="col" className="wq-th">
                    Team B
                  </th>
                  <th scope="col" className="wq-th">
                    Result
                  </th>
                  <th scope="col" className="wq-th text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const voided = row.outcome === "voided";
                  return (
                    <tr
                      key={row.match.id}
                      className={`wq-row ${voided ? "opacity-70" : ""}`}
                    >
                      <td className="wq-td">
                        <div className="font-semibold text-wq-ink">
                          {row.label}
                        </div>
                        <div className="text-xs text-wq-ink-mute">
                          {row.courtName}
                        </div>
                      </td>
                      <td
                        className={`wq-td font-medium ${
                          voided ? "text-wq-ink-mute" : "text-wq-ink"
                        }`}
                      >
                        {playerNames(state, getPlayer, row.match.teamA)}
                      </td>
                      <td
                        className={`wq-td font-medium ${
                          voided ? "text-wq-ink-mute" : "text-wq-ink"
                        }`}
                      >
                        {playerNames(state, getPlayer, row.match.teamB)}
                      </td>
                      <td className="wq-td">
                        <ResultBadge outcome={row.outcome} />
                        {!voided && row.match.finalScore && <span className="ml-2 font-semibold tabular-nums">{row.match.finalScore.join("–")}</span>}
                      </td>
                      <td className="wq-td">
                        {voided ? (
                          <span className="block text-right text-xs text-wq-ink-mute">
                            Preserved
                          </span>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              className="wq-btn wq-btn-ghost"
                              onClick={() =>
                                setModal({ kind: "edit", match: row.match })
                              }
                            >
                              <PencilIcon className="h-4 w-4" />
                              Edit result
                            </button>
                            <button
                              type="button"
                              className="wq-btn wq-btn-ghost text-wq-ink-mute"
                              onClick={() =>
                                setModal({ kind: "void", match: row.match })
                              }
                            >
                              <XIcon className="h-4 w-4" />
                              Void
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal ? (
        modal.kind === "edit" ? (
          <EditResultModal
            key={`edit-${modal.match.id}`}
            match={modal.match}
            onClose={() => setModal(null)}
          />
        ) : (
          <VoidMatchModal
            key={`void-${modal.match.id}`}
            match={modal.match}
            onClose={() => setModal(null)}
          />
        )
      ) : null}
    </section>
  );
}
