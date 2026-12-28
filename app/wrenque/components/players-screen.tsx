"use client";

import { useState } from "react";

import AddPlayerModal from "@/app/wrenque/components/add-player-modal";
import TournamentTeamRegistrationModal from "@/app/wrenque/components/tournament-team-registration-modal";
import EditPlayerModal from "@/app/wrenque/components/edit-player-modal";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import { PencilIcon, PlusIcon, SearchIcon, UsersIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";
import { canJoinOpenPlayQueue, type Player } from "@/app/wrenque/lib/store";

export default function PlayersScreen() {
  const { state, getActiveSession, checkInPlayer, isInSession } = useWrenQue();
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Player | null>(null);

  const active = getActiveSession(state);
  const tournamentActive = !!active?.tournament;
  const tournament = active?.tournament?.schemaVersion === 2 ? active.tournament : undefined;
  const tournamentTeamByPlayer = new Map((tournament?.teams ?? []).flatMap((team) => team.playerIds.map((playerId) => [playerId, team] as const)));
  const lowerQuery = query.trim().toLowerCase();
  const searched = lowerQuery
    ? state.players.filter((player) =>
        player.name.toLowerCase().includes(lowerQuery),
      )
    : state.players;
  const ordered = [...searched].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section aria-labelledby="players-title">
      <h1 id="players-title" className="board-heading">Players</h1>
      <div className="board-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-wq-purple-soft px-4 py-3">
          <p className="text-sm text-wq-ink-soft">
            {state.players.length} saved{" "}
            {state.players.length === 1 ? "player" : "players"}
            {active ? ` · ${active.name}` : " · no active session"}
          </p>
          <button type="button" className="wq-btn wq-btn-primary" disabled={active?.tournament?.lifecycle === "round-robin"} onClick={() => setAddOpen(true)}>
            <PlusIcon className="h-4 w-4" />
            {tournamentActive ? "Add Teams" : "Add player"}
          </button>
        </div>

        {state.players.length > 0 ? (
          <div className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 rounded-lg border border-wq-border bg-[#fafbfe] px-3 py-2">
                <SearchIcon className="h-4 w-4 text-wq-ink-mute" />
                <input
                  type="search"
                  aria-label="Search players"
                  placeholder="Search players..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="w-full bg-transparent text-sm text-wq-ink outline-none placeholder:text-wq-ink-mute"
                />
              </div>
            </div>

            {ordered.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-wq-border px-3 py-6 text-center text-sm text-wq-ink-mute">
                No saved players match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <div className="relative mt-4 overflow-x-auto">
                <table className="w-full min-w-[42rem] border-collapse">
                  <thead>
                    <tr>
                      <th scope="col" className="wq-th">Player</th>
                      <th scope="col" className="wq-th">Skill</th>
                      <th scope="col" className="wq-th">Session</th>
                      <th scope="col" className="wq-th text-right">Games played</th>
                      <th scope="col" className="wq-th text-right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordered.map((player) => {
                      const inSession = isInSession(state, player.id);
                      const gamesPlayed = active
                        ? getGamesPlayedForPlayer(state, active.id, player.id)
                        : 0;
                      return (
                        <tr key={player.id} className="wq-row">
                          <td className="wq-td font-semibold text-wq-ink">{player.name}</td>
                          <td className="wq-td">
                            <SkillBadge level={player.skillLevel} />
                          </td>
                          <td className="wq-td">
                            {tournamentActive ? tournamentTeamByPlayer.has(player.id) ? (
                              <span className="wq-badge wq-badge-idle">{tournamentTeamByPlayer.get(player.id)!.name}</span>
                            ) : <span className="text-sm text-wq-ink-mute">Not on a tournament team</span> : inSession ? (
                              <span className="wq-badge wq-badge-idle">In session</span>
                            ) : (
                              <span className="text-sm text-wq-ink-mute">Not checked in</span>
                            )}
                          </td>
                          <td className="wq-td text-right font-wq-mono text-sm tabular-nums text-wq-ink-soft">
                            {gamesPlayed}
                          </td>
                          <td className="wq-td">
                            <div className="flex items-center justify-end gap-2">
                              {canJoinOpenPlayQueue(active, player.id) ? (
                                <button
                                  type="button"
                                  className="wq-btn wq-btn-soft"
                                  onClick={() => checkInPlayer(player.id)}
                                >
                                  Check in
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="wq-btn wq-btn-ghost"
                                onClick={() => setEditing(player)}
                              >
                                <PencilIcon className="h-4 w-4" />
                                Edit
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {!active && state.players.length > 0 ? (
              <p className="mt-4 border-t border-wq-border pt-3 text-sm text-wq-ink-soft">
                No active session — start one on the dashboard to check players in.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 py-12 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
              <UsersIcon className="h-5 w-5" />
            </span>
            <h2 className="mt-1 text-base font-bold text-wq-ink">No players yet</h2>
            <p className="max-w-[21rem] text-sm leading-relaxed text-wq-ink-soft">
              {tournamentActive
                ? "Add a tournament team to create and register its two player profiles. Tournament registration will not add players to the Open Play queue."
                : "Add your first player with a name and a skill level. They will be ready to check into any session."}
            </p>
            <button type="button" className="wq-btn wq-btn-primary mt-2" disabled={active?.tournament?.lifecycle === "round-robin"} onClick={() => setAddOpen(true)}>
              <PlusIcon className="h-4 w-4" />
              {tournamentActive ? "Add Teams" : "Add player"}
            </button>
          </div>
        )}
      </div>

      {addOpen ? tournamentActive
        ? <TournamentTeamRegistrationModal onClose={() => setAddOpen(false)} />
        : <AddPlayerModal onClose={() => setAddOpen(false)} /> : null}
      {editing ? <EditPlayerModal player={editing} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}
