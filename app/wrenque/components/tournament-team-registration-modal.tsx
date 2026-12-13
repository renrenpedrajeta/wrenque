"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";

import Modal from "@/app/wrenque/components/modal";
import { LockIcon, LinkIcon } from "@/app/wrenque/components/icons";
import { SkillBadge, SkillSelect } from "@/app/wrenque/components/skill-select";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { duplicateNameError, getOperationalSyncStatus, isPlayerNameTaken, subscribe, type SkillLevel, type TournamentTeam, type TournamentTeamInput, type TournamentTeamPlayerInput } from "@/app/wrenque/lib/store";
import { filterTournamentTeamPlayers } from "@/app/wrenque/lib/tournament-team-picker";

type PlayerDraft =
  | { kind: "saved"; playerId: string }
  | { kind: "new"; name: string; skillLevel: SkillLevel };

function newPlayerDraft(): PlayerDraft {
  return { kind: "new", name: "", skillLevel: 3 };
}

function TournamentPlayerPicker({
  label,
  players,
  teams,
  editingTeamId,
  otherSelectedPlayerId,
  value,
  onPick,
}: {
  label: string;
  players: ReturnType<typeof useWrenQue>["state"]["players"];
  teams: NonNullable<ReturnType<typeof useWrenQue>["state"]["sessions"][number]["tournament"]>["teams"];
  editingTeamId?: string;
  otherSelectedPlayerId?: string;
  value: string;
  onPick: (id: string) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selected = players.find((player) => player.id === value);
  const choices = filterTournamentTeamPlayers(players, teams ?? [], { selectedPlayerId: value, otherSelectedPlayerId, editingTeamId, query });

  return (
    <div className="relative">
      <label className="sr-only" htmlFor={`${listId}-input`}>{label}</label>
      <input
        id={`${listId}-input`}
        type="search"
        role="combobox"
        aria-label={label}
        aria-controls={listId}
        aria-expanded={open}
        aria-autocomplete="list"
        value={open ? query : selected?.name ?? ""}
        placeholder="Search and select player"
        onFocus={() => { setOpen(true); setQuery(""); }}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        className="w-full rounded-lg border border-wq-border bg-white px-3 py-2.5 text-sm text-wq-ink outline-none transition-colors placeholder:text-wq-ink-mute focus:border-wq-purple"
      />
      {open ? (
        <div id={listId} role="listbox" aria-label={`${label} options`} className="absolute left-0 right-0 top-full z-40 mt-1 max-h-48 overflow-auto rounded-lg border border-wq-border bg-white p-1 shadow-lg">
          {choices.length ? choices.map((player) => (
            <button
              key={player.id}
              type="button"
              role="option"
              aria-selected={player.id === value}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { onPick(player.id); setQuery(""); setOpen(false); }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[#f4f2ff] focus:bg-[#f4f2ff] focus:outline-none"
            >
              <span className="truncate">{player.name}</span>
              <SkillBadge level={player.skillLevel} className="shrink-0" />
            </button>
          )) : <p className="px-3 py-2 text-sm text-wq-ink-mute">No eligible saved players found.</p>}
        </div>
      ) : null}
    </div>
  );
}

function PlayerSlot({
  number,
  draft,
  onChange,
  players,
  teams,
  editingTeamId,
  otherSelectedPlayerId,
  error,
}: {
  number: 1 | 2;
  draft: PlayerDraft;
  onChange: (next: PlayerDraft) => void;
  players: ReturnType<typeof useWrenQue>["state"]["players"];
  teams: NonNullable<ReturnType<typeof useWrenQue>["state"]["sessions"][number]["tournament"]>["teams"];
  editingTeamId?: string;
  otherSelectedPlayerId?: string;
  error: string | null;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-[#ded8ff] bg-[#f7f5ff] p-4">
      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-wq-purple-deep">Player {number}</h3>
      <div className="mt-3 inline-flex rounded-lg border border-wq-border bg-white p-1" role="group" aria-label={`Player ${number} source`}>
        {(["saved", "new"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() => onChange(kind === "saved" ? { kind: "saved", playerId: "" } : newPlayerDraft())}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${draft.kind === kind ? "bg-wq-purple-soft text-wq-purple-deep" : "text-wq-ink-soft hover:bg-[#f4f5f9]"}`}
          >
            {kind === "saved" ? "Saved player" : "New player"}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {draft.kind === "saved" ? (
          <TournamentPlayerPicker
            label={`Player ${number} saved player`}
            players={players}
            teams={teams}
            editingTeamId={editingTeamId}
            otherSelectedPlayerId={otherSelectedPlayerId}
            value={draft.playerId}
            onPick={(playerId) => onChange({ kind: "saved", playerId })}
          />
        ) : (
          <div className="space-y-3">
            <div>
              <label htmlFor={`tournament-player-${number}-name`} className="mb-1.5 block text-xs font-semibold text-wq-ink">Player name</label>
              <input
                id={`tournament-player-${number}-name`}
                value={draft.name}
                maxLength={60}
                onChange={(event) => onChange({ ...draft, name: event.target.value })}
                placeholder="Enter player name"
                className="w-full rounded-lg border border-wq-border bg-white px-3 py-2.5 text-sm text-wq-ink outline-none focus:border-wq-purple"
              />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-wq-ink">Skill level</span>
              <SkillSelect value={draft.skillLevel} onChange={(skillLevel) => onChange({ ...draft, skillLevel })} />
            </div>
          </div>
        )}
      </div>
      {error ? <p role="alert" className="mt-2 text-xs font-medium text-[#a33a2c]">{error}</p> : null}
    </section>
  );
}

function duplicateDraftNames(first: PlayerDraft, second: PlayerDraft): boolean {
  return first.kind === "new" && second.kind === "new" && !!first.name.trim() &&
    first.name.trim().toLowerCase() === second.name.trim().toLowerCase();
}

export default function TournamentTeamRegistrationModal({
  onClose,
  team,
}: {
  onClose: () => void;
  team?: TournamentTeam;
}) {
  const { state, getActiveSession, registerTournamentTeam, editTournamentTeam } = useWrenQue();
  const syncStatus = useSyncExternalStore(subscribe, getOperationalSyncStatus, getOperationalSyncStatus);
  const active = getActiveSession(state);
  const tournament = active?.tournament
    ? active.tournament.schemaVersion === 2
      ? active.tournament
      : { schemaVersion: 2 as const, lifecycle: "registration" as const, teams: [], nextTeamNumber: 1 }
    : undefined;
  const [teamName, setTeamName] = useState(team?.name ?? "");
  const [players, setPlayers] = useState<[PlayerDraft, PlayerDraft]>(() => [
    { kind: "saved", playerId: team?.playerIds[0] ?? "" },
    { kind: "saved", playerId: team?.playerIds[1] ?? "" },
  ]);
  const [error, setError] = useState("");
  const [pendingTeamId, setPendingTeamId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingTeamId) return;
    const saved = syncStatus.mode === "local" || (syncStatus.state === "saved" &&
      getActiveSession(state)?.tournament?.schemaVersion === 2 &&
      getActiveSession(state)!.tournament!.teams.some((row) => row.id === pendingTeamId));
    if (saved) onClose();
  }, [pendingTeamId, syncStatus, state, onClose, getActiveSession]);

  function setPlayer(slot: 0 | 1, next: PlayerDraft) {
    setPlayers((current) => {
      const updated: [PlayerDraft, PlayerDraft] = [...current];
      updated[slot] = next;
      return updated;
    });
    setError("");
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!active || !tournament) { setError("Tournament Registration is not active."); return; }
    if (players[0].kind === "saved" && !players[0].playerId || players[1].kind === "saved" && !players[1].playerId) {
      setError("Select two players before adding the team.");
      return;
    }
    if (duplicateDraftNames(players[0], players[1])) { setError(duplicateNameError(players[0].kind === "new" ? players[0].name : "")); return; }
    for (const draft of players) {
      if (draft.kind === "new" && isPlayerNameTaken(state, draft.name)) { setError(duplicateNameError(draft.name)); return; }
    }
    const input: TournamentTeamInput = {
      name: teamName,
      player1: players[0] as TournamentTeamPlayerInput,
      player2: players[1] as TournamentTeamPlayerInput,
    };
    const result = team ? editTournamentTeam(team.id, input) : registerTournamentTeam(input);
    if (!result.ok) { setError(result.error); return; }
    if (syncStatus.mode === "local") onClose();
    else setPendingTeamId(result.team.id);
  }

  const occupied = players.map((draft) => draft.kind === "saved" ? draft.playerId : "");
  const serverFailure = !!pendingTeamId && ["offline", "conflict", "unauthorized", "error", "review"].includes(syncStatus.state);
  const saving = !!pendingTeamId && syncStatus.state === "saving";
  const canSubmit = !!tournament && players.every((draft) => draft.kind === "saved" ? !!draft.playerId : !!draft.name.trim()) && !saving && (syncStatus.mode !== "server" || syncStatus.state === "saved");
  const fallbackName = team?.name ?? `Team ${tournament?.nextTeamNumber ?? (tournament?.teams.length ?? 0) + 1}`;

  return (
    <Modal title={team ? "Edit Team" : "Add Teams"} onClose={onClose} widthClassName="max-w-3xl">
      <form onSubmit={handleSave} className="space-y-4">
        <p className="text-sm text-wq-ink-soft">Register two players as one tournament team.</p>
        <div>
          <label htmlFor="tournament-team-name" className="mb-1.5 block text-xs font-bold uppercase tracking-[0.08em] text-wq-ink-mute">Team name (optional)</label>
          <input id="tournament-team-name" value={teamName} maxLength={60} onChange={(event) => setTeamName(event.target.value)} placeholder={fallbackName} className="w-full rounded-lg border border-wq-border bg-white px-3 py-2.5 text-sm text-wq-ink outline-none focus:border-wq-purple" />
        </div>

        <div className="grid gap-3">
          <PlayerSlot number={1} draft={players[0]} onChange={(next) => setPlayer(0, next)} players={state.players} teams={tournament?.teams ?? []} editingTeamId={team?.id} otherSelectedPlayerId={occupied[1] || undefined} error={players[0].kind === "new" && isPlayerNameTaken(state, players[0].name) ? duplicateNameError(players[0].name) : null} />
          <PlayerSlot number={2} draft={players[1]} onChange={(next) => setPlayer(1, next)} players={state.players} teams={tournament?.teams ?? []} editingTeamId={team?.id} otherSelectedPlayerId={occupied[0] || undefined} error={players[1].kind === "new" && isPlayerNameTaken(state, players[1].name) ? duplicateNameError(players[1].name) : null} />
        </div>

        <div className="flex items-center justify-center gap-2 py-0.5 text-sm font-semibold text-wq-purple-deep">
          <LinkIcon className="h-4 w-4" />
          Fixed Tournament Partners
        </div>

        <div className="rounded-xl border border-wq-border bg-[#fafbfe] px-4 py-3">
          <div className="text-xs font-bold uppercase tracking-[0.08em] text-wq-ink-mute">Team preview</div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div className="min-w-0 truncate text-sm font-semibold text-wq-ink">
              {teamName.trim() || fallbackName}
              <span className="mx-2 text-wq-ink-mute">·</span>
              {players.map((draft, index) => draft.kind === "saved"
                ? state.players.find((player) => player.id === draft.playerId)?.name || `Player ${index + 1}`
                : draft.name.trim() || `Player ${index + 1}`).join(" + ")}
            </div>
            <LockIcon className="h-5 w-5 shrink-0 text-wq-purple-deep" />
          </div>
        </div>

        {(error || saving || serverFailure) ? <p role={error || serverFailure ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${error || serverFailure ? "bg-[#fdeeee] text-[#a33a2c]" : "bg-wq-purple-soft text-wq-purple-deep"}`}>{error || (serverFailure ? syncStatus.message ?? "The team was not saved. Review the venue sync status." : "Saving the team and player profiles to the venue…")}</p> : null}
        <div className="flex justify-end gap-2 border-t border-wq-border pt-3">
          <button type="button" className="wq-btn wq-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="wq-btn wq-btn-primary" disabled={!canSubmit}>{saving ? "Saving…" : team ? "Save changes" : "Add Team"}</button>
        </div>
      </form>
    </Modal>
  );
}
