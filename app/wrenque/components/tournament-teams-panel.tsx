"use client";

import { useState, useSyncExternalStore } from "react";

import ScoringRules from "./scoring-rules";
import { defaultRules, progress } from "../lib/tournament-play";
import RoundRobinDashboard from "./round-robin-dashboard";
import Modal from "./modal";
import { TrophyIcon, LockIcon, PencilIcon, PlusIcon } from "@/app/wrenque/components/icons";
import RemoveIconButton from "@/app/wrenque/components/remove-icon-button";
import TournamentTeamRegistrationModal from "@/app/wrenque/components/tournament-team-registration-modal";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { getOperationalSyncStatus, startTournament, subscribe, type TournamentTeam } from "@/app/wrenque/lib/store";

export default function TournamentTeamsPanel({ onAddTeam }: { onAddTeam: () => void }) {
  const { state, getActiveSession, removeTournamentTeam } = useWrenQue();
  const syncStatus = useSyncExternalStore(subscribe, getOperationalSyncStatus, getOperationalSyncStatus);
  const session = getActiveSession(state);
  const [editing, setEditing] = useState<TournamentTeam | null>(null);
  const [error, setError] = useState("");
  const [rules,setRules] = useState(defaultRules);
  const [review, setReview] = useState<string | null>(null);
  if (!session?.tournament) return null;
  const teams = session.tournament.schemaVersion === 2 ? session.tournament.teams : [];
  const schedule = session.tournament.lifecycle === "round-robin" ? session.tournament.schedule : null;
  const stats = session.tournament.lifecycle === "round-robin" ? progress(session.tournament.schedule,session.tournament.play) : null;
  const rounds = teams.length - (teams.length % 2 === 0 ? 1 : 0);
  const games = teams.length * (teams.length - 1) / 2;
  const participantCount = new Set(teams.flatMap((team) => team.playerIds)).size;
  const playersById = new Map(state.players.map((player) => [player.id, player]));
  const busy = syncStatus.mode === "server" && syncStatus.state !== "saved";

  function handleRemove(team: TournamentTeam) {
    setError("");
    if (!removeTournamentTeam(team.id)) setError("The team could not be removed. Check venue save status and try again.");
  }

  function teamPlayer(team: TournamentTeam, index: 0 | 1) {
    const player = playersById.get(team.playerIds[index]);
    return player ? <><span className="block truncate font-semibold text-wq-ink">{player.name}</span><SkillBadge level={player.skillLevel} /></> : <span className="text-wq-ink-mute">Player unavailable</span>;
  }

  return (
    <>
      <section aria-labelledby="tournament-teams-title" className="space-y-6">
        <section aria-label="Tournament summary" className={schedule ? "grid grid-cols-2 gap-3 sm:grid-cols-4" : "grid grid-cols-3 gap-3"}>
          {(schedule ? [["Teams",teams.length],["Players",participantCount],["Matches",stats!.completed+"/"+games],["Round",(stats!.round < 0 ? rounds : stats!.round+1)+"/"+rounds]] :
            [["Registered Teams",teams.length],["Tournament Players",participantCount],["Courts",session.courtCount]]).map(([label,value]) =>
            <div key={label} className="wq-card p-4"><div className="text-sm text-wq-ink-soft">{label}</div><strong className="text-xl">{value}</strong></div>)}
        </section>
        {schedule && <RoundRobinDashboard session={session} schedule={schedule} teams={teams} players={state.players} />}
        <section aria-labelledby="tournament-teams-title" className="wq-card min-w-0 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="tournament-teams-title" className="wq-title">Tournament Teams</h2>
              <p className="mt-1 text-sm text-wq-ink-soft">{schedule ? "Registration closed · Partnerships locked" : "Registered doubles partnerships."}</p>
            </div>
            {!schedule && <button type="button" className="wq-btn wq-btn-ghost" onClick={onAddTeam} disabled={busy}>
              <PlusIcon className="h-4 w-4" /> Add Teams
            </button>}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse">
              <thead><tr>
                <th scope="col" className="wq-th">#</th>
                <th scope="col" className="wq-th">Team</th>
                <th scope="col" className="wq-th">Player 1</th>
                <th scope="col" className="wq-th">Player 2</th>
                <th scope="col" className="wq-th">Lock</th>
                {!schedule && <th scope="col" className="wq-th text-right">Actions</th>}
              </tr></thead>
              <tbody>
                {teams.map((team) => (
                  <tr key={team.id} className="wq-row">
                    <td className="wq-td font-wq-mono text-sm text-wq-ink-mute">{team.teamNumber}</td>
                    <td className="wq-td font-semibold text-wq-ink">{team.name || `Team ${team.teamNumber}`}</td>
                    <td className="wq-td">{teamPlayer(team, 0)}</td>
                    <td className="wq-td">{teamPlayer(team, 1)}</td>
                    <td className="wq-td"><span className="inline-flex items-center gap-1.5 text-xs font-semibold text-wq-purple-deep"><LockIcon className="h-4 w-4" /> Fixed</span></td>
                    {!schedule && <td className="wq-td">
                      <div className="flex items-center justify-end gap-2">
                        <button type="button" className="wq-btn wq-btn-ghost h-8 w-8 p-0" aria-label={`Edit Team ${team.teamNumber}`} title="Edit team" onClick={() => { setError(""); setEditing(team); }} disabled={busy}><PencilIcon className="h-4 w-4" /></button>
                        <RemoveIconButton label={`Remove Team ${team.teamNumber}`} title="Remove team" disabled={busy} onClick={() => handleRemove(team)} />
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!teams.length ? <div className="border-t border-wq-border px-3 py-10 text-center text-sm text-wq-ink-mute">No tournament teams yet. Add a team to begin registration.</div> : null}
          </div>

          {error ? <p role="alert" className="mt-3 text-sm text-[#a33a2c]">{error}</p> : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-wq-border pt-3 text-sm text-wq-ink-soft">
            <span>{teams.length} {teams.length === 1 ? "team" : "teams"} · {participantCount} {participantCount === 1 ? "player" : "players"}</span>
            {!schedule && <button type="button" className="wq-btn wq-btn-primary" disabled={busy || teams.length < 4} onClick={() => { setError(""); setReview(JSON.stringify(session.tournament)); }}>Start Tournament</button>}
          </div>
          {!schedule && <p className="text-sm text-wq-ink-soft">{teams.length < 4 ? "At least 4 teams are required to start." : "Registration Open"}</p>}
        </section>
      </section>

      {review && !schedule && <Modal title="Start Tournament?" icon={<span className="rounded-lg bg-wq-purple-soft p-2 text-wq-purple-deep"><TrophyIcon className="h-5 w-5" /></span>} widthClassName="max-w-xl" onClose={() => { if (!busy) setReview(null); }}>
        <div className="space-y-4">
          <p>Finalize the registered teams and generate the official Round Robin schedule.</p>
          <dl className="grid grid-cols-2 gap-2">{[["Registered Teams",teams.length],["Tournament Players",participantCount],["Round Robin Rounds",rounds],["Round Robin Matches",games]].map(([label,value])=><div key={label} className="rounded-lg border border-wq-border bg-wq-purple-soft p-3"><dt className="text-sm">{label}</dt><dd className="text-xl font-bold text-wq-purple-deep">{value}</dd></div>)}</dl>
          <ScoringRules value={rules} onChange={setRules} />
          <strong>After starting the tournament</strong>
          <ul className="list-disc space-y-1 pl-5 text-sm"><li>Team partnerships will be locked.</li><li>Adding, editing and removing teams will close.</li><li>The official schedule will be generated.</li><li>Each team will face every other team once.</li></ul>
          {teams.length < 4 && <p>Register at least four teams to start.</p>}
          {(error || (busy && syncStatus.message)) && <p role="status">{error || syncStatus.message}</p>}
          <div className="flex justify-end gap-2">
            <button className="wq-btn wq-btn-ghost" onClick={() => setReview(null)}>Cancel</button>
            <button className="wq-btn wq-btn-primary" disabled={busy || teams.length < 4} onClick={() => setError(startTournament(session.id, review,rules) ?? "")}>Start Tournament</button>
          </div>
        </div>
      </Modal>}
      {editing ? <TournamentTeamRegistrationModal team={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
