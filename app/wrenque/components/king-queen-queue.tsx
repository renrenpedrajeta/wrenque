"use client";

import { useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import { ChevronDownIcon, ChevronUpIcon, CourtIcon, PencilIcon, PlayCircleIcon, UserPlusIcon, XIcon } from "@/app/wrenque/components/icons";
import { SkillBadge } from "@/app/wrenque/components/skill-select";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import type { KingQueenTeam } from "@/app/wrenque/lib/store";

type TeamForm = { team: KingQueenTeam; courtId: string };
type ConfirmAction = { kind: "team" | "holder"; teamId: string } | null;

export default function KingQueenQueue() {
  const {
    state, getActiveSession, getPlayer, getCourts, getKingQueenTeams,
    getKingQueenRotations, getKingQueenTeamEligiblePlayerIds, getKingQueenActiveMatch,
    registerKingQueenTeam, editKingQueenTeam, moveKingQueenTeam, removeKingQueenTeam,
    removeKingQueenHolder, startKingQueenTeam,
  } = useWrenQue();
  const session = getActiveSession(state);
  const [playerOneId, setPlayerOneId] = useState("");
  const [playerTwoId, setPlayerTwoId] = useState("");
  const [teamName, setTeamName] = useState("");
  const [registrationCourtId, setRegistrationCourtId] = useState("");
  const [editing, setEditing] = useState<TeamForm | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const courts = session ? getCourts(session) : [];
  const teams = session ? getKingQueenTeams(session) : [];
  const rotations = session ? getKingQueenRotations(session) : [];
  const eligiblePlayers = session ? getKingQueenTeamEligiblePlayerIds(session) : [];
  const teamById = new Map(teams.map((team) => [team.id, team]));
  const playerName = (id: string) => getPlayer(state, id)?.name ?? "Unknown player";
  const courtName = (courtId: string) => courts.find((court) => court.id === courtId)?.name ?? `${courtId} (not configured)`;
  const registrationCourt = courts.some((court) => court.id === registrationCourtId) ? registrationCourtId : courts[0]?.id ?? "";

  if (!KING_QUEEN_AVAILABLE || !session || session.kingQueenEnabled === false) return null;

  function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!playerOneId || !playerTwoId || !registrationCourt) {
      setError("Choose two players and a configured court.");
      return;
    }
    const result = registerKingQueenTeam({ playerIds: [playerOneId, playerTwoId], name: teamName, courtId: registrationCourt });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPlayerOneId("");
    setPlayerTwoId("");
    setTeamName("");
    setNotice(`${result.team.name} was added to ${courtName(registrationCourt)}.`);
  }

  function start(team: KingQueenTeam, courtId: string) {
    setError("");
    setNotice("");
    const result = startKingQueenTeam(team.id, courtId);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(result.kind === "holder"
      ? `${team.name} is now the ${courtName(courtId)} holder. Start the next waiting team to begin a match.`
      : `${team.name} started on ${courtName(courtId)}.`);
  }

  function confirmRemoval() {
    if (!confirmAction) return;
    const team = teamById.get(confirmAction.teamId);
    if (!team) return;
    const removed = confirmAction.kind === "holder"
      ? removeKingQueenHolder(team.id)
      : removeKingQueenTeam(team.id);
    setConfirmAction(null);
    if (removed) setNotice(`${team.name} was removed from King & Queen and returned to the end of Main Waiting Queue.`);
    else setError("This team cannot be removed while it is in a live match. Finish or resolve that match first.");
  }

  function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const first = (document.getElementById("kq-edit-player-one") as HTMLSelectElement | null)?.value ?? "";
    const second = (document.getElementById("kq-edit-player-two") as HTMLSelectElement | null)?.value ?? "";
    const name = (document.getElementById("kq-edit-team-name") as HTMLInputElement | null)?.value ?? "";
    const courtId = (document.getElementById("kq-edit-court") as HTMLSelectElement | null)?.value ?? "";
    const result = editKingQueenTeam(editing.team.id, { playerIds: [first, second], name, courtId });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setNotice(`${result.team.name} was updated.`);
    setEditing(null);
  }

  return (
    <section aria-labelledby="king-queen-queue-title" className="wq-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="king-queen-queue-title" className="wq-title">King &amp; Queen of Courts</h2>
          <p className="mt-0.5 text-sm text-wq-ink-soft">Register premade teams. Each court runs its own winner-stays-on rotation.</p>
        </div>
      </div>

      <form className="mt-4 grid gap-2 rounded-xl border border-wq-border bg-[#fafbfe] p-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto]" onSubmit={handleRegister}>
        <label className="flex flex-col gap-1 text-xs font-semibold text-wq-ink-soft">
          Player 1
          <select aria-label="King and Queen Player 1" className="rounded-lg border border-wq-border bg-white px-3 py-2 text-sm font-normal text-wq-ink" value={playerOneId} onChange={(event) => setPlayerOneId(event.target.value)}>
            <option value="">Select player</option>
            {eligiblePlayers.filter((id) => id !== playerTwoId).map((id) => <option key={id} value={id}>{playerName(id)}{session.waitingQueue.includes(id) ? " · Main queue" : ""}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-wq-ink-soft">
          Player 2
          <select aria-label="King and Queen Player 2" className="rounded-lg border border-wq-border bg-white px-3 py-2 text-sm font-normal text-wq-ink" value={playerTwoId} onChange={(event) => setPlayerTwoId(event.target.value)}>
            <option value="">Select player</option>
            {eligiblePlayers.filter((id) => id !== playerOneId).map((id) => <option key={id} value={id}>{playerName(id)}{session.waitingQueue.includes(id) ? " · Main queue" : ""}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-wq-ink-soft">
          Team name <span className="font-normal">(optional)</span>
          <input id="kq-register-team-name" className="rounded-lg border border-wq-border bg-white px-3 py-2 text-sm font-normal text-wq-ink" value={teamName} onChange={(event) => setTeamName(event.target.value)} maxLength={60} placeholder="Player names by default" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-wq-ink-soft">
          Rotation court
          <select aria-label="King and Queen rotation court" className="rounded-lg border border-wq-border bg-white px-3 py-2 text-sm font-normal text-wq-ink" value={registrationCourt} onChange={(event) => setRegistrationCourtId(event.target.value)}>
            {courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
          </select>
        </label>
        <div className="flex items-end">
          <button type="submit" className="wq-btn wq-btn-primary w-full" disabled={!playerOneId || !playerTwoId || !registrationCourt}><UserPlusIcon className="h-4 w-4" />Register team</button>
        </div>
      </form>

      {error ? <p role="alert" className="mt-3 rounded-lg border border-[#efc8c8] bg-[#fff6f6] px-3 py-2 text-sm font-medium text-[#a63838]">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 rounded-lg border border-[#d8e8dc] bg-[#f5fbf6] px-3 py-2 text-sm text-[#316342]">{notice}</p> : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {rotations.map((rotation) => {
          const holder = rotation.holderTeamId ? teamById.get(rotation.holderTeamId) : undefined;
          const activeMatch = getKingQueenActiveMatch(session, rotation.courtId);
          const waiting = rotation.waitingTeamIds.map((id) => teamById.get(id)).filter((team): team is KingQueenTeam => !!team);
          const configured = courts.some((court) => court.id === rotation.courtId);
          return (
            <article key={rotation.courtId} className="overflow-hidden rounded-xl border border-wq-border bg-white">
              <header className="flex items-center gap-2 border-b border-wq-border px-4 py-3">
                <CourtIcon className="h-4 w-4 text-wq-purple" />
                <h3 className="font-bold text-wq-ink">{courtName(rotation.courtId)}</h3>
                {!configured ? <span className="wq-badge wq-badge-soft">Needs court resolution</span> : null}
                <span className="ml-auto wq-badge wq-badge-soft">{activeMatch ? "Playing" : holder ? "Holder ready" : "Needs holder"}</span>
              </header>
              <div className="space-y-3 p-4">
                {!configured ? <p role="alert" className="text-sm text-[#a63838]">This rotation is outside the current session court count. Its teams are retained; move waiting teams or explicitly resolve the holder.</p> : null}
                {holder ? (
                  <div className="rounded-lg border border-[#e6d7a6] bg-[#fffbed] p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#7f6421]">Current holder · Team A</p>
                    <p className="mt-1 font-semibold text-wq-ink">{holder.name}</p>
                    <p className="mt-0.5 text-sm text-wq-ink-soft">{holder.playerIds.map(playerName).join(" · ")}</p>
                    {activeMatch ? <p className="mt-2 text-xs font-medium text-wq-purple-deep">Match in progress against {activeMatch.kingQueenTeamBNames ?? teamById.get(activeMatch.kingQueenTeamBId ?? "")?.name ?? "the challenger"}.</p> : null}
                    {!activeMatch ? <button type="button" className="wq-btn wq-btn-ghost mt-3 text-wq-ink-mute" onClick={() => setConfirmAction({ kind: "holder", teamId: holder.id })}><XIcon className="h-4 w-4" />Resolve holder and return team</button> : null}
                  </div>
                ) : <p className="rounded-lg border border-dashed border-wq-border p-3 text-sm text-wq-ink-soft">No holder yet. Start the first waiting team to establish this court’s King &amp; Queen.</p>}

                {waiting.length ? <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2"><h4 className="text-sm font-bold text-wq-ink">{holder ? "Waiting challenger teams" : "Waiting teams"}</h4><span className="text-xs text-wq-ink-mute">FIFO · {waiting.length} {waiting.length === 1 ? "team" : "teams"}</span></div>
                  <div className="space-y-2">
                    {waiting.map((team, index) => {
                      const next = index === 0 && !activeMatch && configured;
                      return <article key={team.id} className="rounded-lg border border-wq-border bg-[#fafbfe]">
                        <div className="flex flex-wrap items-start gap-3 px-3 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2"><span className="wq-badge wq-badge-soft">{!holder && index === 0 ? "First holder" : index === 0 ? "Next challenger" : `Queue ${index + 1}`}</span><span className="font-semibold text-wq-ink">{team.name}</span></div>
                            <p className="mt-1 text-sm text-wq-ink-soft">{team.playerIds.map(playerName).join(" · ")}</p>
                            <div className="mt-1 flex flex-wrap gap-1">{team.playerIds.map((id) => { const player = getPlayer(state, id); return player ? <SkillBadge key={id} level={player.skillLevel} /> : null; })}</div>
                          </div>
                          <div className="flex w-full flex-wrap items-center gap-2 border-t border-wq-border pt-2 sm:w-auto sm:border-0 sm:pt-0">
                            <button type="button" className="wq-btn wq-btn-ghost" aria-label={`Edit ${team.name}`} onClick={() => { setError(""); setEditing({ team, courtId: rotation.courtId }); }}><PencilIcon className="h-4 w-4" />Edit</button>
                            <button type="button" className="wq-btn wq-btn-primary" disabled={!next} title={!configured ? "This court is not configured." : activeMatch ? "This court already has a live match." : index > 0 ? "Only the first waiting team can start." : undefined} onClick={() => start(team, rotation.courtId)}><PlayCircleIcon className="h-4 w-4" />{holder ? "Start" : "Start as holder"}</button>
                            <button type="button" className="wq-btn wq-btn-ghost ml-auto text-wq-ink-mute" aria-label={`Remove ${team.name}`} onClick={() => setConfirmAction({ kind: "team", teamId: team.id })}><XIcon className="h-4 w-4" />Remove</button>
                            <span className="ml-auto flex items-center gap-1 sm:ml-0">
                              <button type="button" className="wq-btn wq-btn-ghost h-8 w-8 p-0" aria-label={`Move ${team.name} up`} disabled={index === 0} onClick={() => moveKingQueenTeam(team.id, "up")}><ChevronUpIcon className="h-4 w-4" /></button>
                              <button type="button" className="wq-btn wq-btn-ghost h-8 w-8 p-0" aria-label={`Move ${team.name} down`} disabled={index === waiting.length - 1} onClick={() => moveKingQueenTeam(team.id, "down")}><ChevronDownIcon className="h-4 w-4" /></button>
                            </span>
                          </div>
                        </div>
                      </article>;
                    })}
                  </div>
                </div> : <p className="text-sm text-wq-ink-mute">No challenger waiting. The holder stays assigned until a team is registered.</p>}
              </div>
            </article>
          );
        })}
      </div>

      {confirmAction ? (() => {
        const team = teamById.get(confirmAction.teamId);
        if (!team) return null;
        return <div role="alertdialog" aria-label="Confirm team removal" className="mt-4 rounded-lg border border-[#ead6b4] bg-[#fffaf0] p-3">
          <p className="text-sm text-wq-ink">{confirmAction.kind === "holder" ? "Resolve this court holder" : "Remove this waiting team"}: {team.name}. Both players will return to the end of Main Waiting Queue. The team record remains available for historical matches.</p>
          <div className="mt-2 flex flex-wrap gap-2"><button type="button" className="wq-btn wq-btn-primary" onClick={confirmRemoval}>Confirm and return players</button><button type="button" className="wq-btn wq-btn-ghost" onClick={() => setConfirmAction(null)}>Keep team</button></div>
        </div>;
      })() : null}

      {editing ? <Modal title={`Edit ${editing.team.name}`} onClose={() => setEditing(null)}>
        <form className="space-y-3" onSubmit={saveEdit}>
          <label className="flex flex-col gap-1 text-sm font-semibold text-wq-ink">Team name
            <input id="kq-edit-team-name" defaultValue={editing.team.name} maxLength={60} className="rounded-lg border border-wq-border bg-white px-3 py-2 font-normal" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-wq-ink">Player 1
            <select id="kq-edit-player-one" defaultValue={editing.team.playerIds[0]} className="rounded-lg border border-wq-border bg-white px-3 py-2 font-normal">{[...new Set([...editing.team.playerIds, ...getKingQueenTeamEligiblePlayerIds(session, editing.team.id)])].filter((id) => id !== editing.team.playerIds[1]).map((id) => <option key={id} value={id}>{playerName(id)}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-wq-ink">Player 2
            <select id="kq-edit-player-two" defaultValue={editing.team.playerIds[1]} className="rounded-lg border border-wq-border bg-white px-3 py-2 font-normal">{[...new Set([...editing.team.playerIds, ...getKingQueenTeamEligiblePlayerIds(session, editing.team.id)])].filter((id) => id !== editing.team.playerIds[0]).map((id) => <option key={id} value={id}>{playerName(id)}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-wq-ink">Rotation court
            <select id="kq-edit-court" defaultValue={editing.courtId} className="rounded-lg border border-wq-border bg-white px-3 py-2 font-normal">{courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}</select>
          </label>
          {error ? <p role="alert" className="text-sm text-[#a63838]">{error}</p> : null}
          <div className="flex justify-end gap-2 border-t border-wq-border pt-3"><button type="button" className="wq-btn wq-btn-ghost" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="wq-btn wq-btn-primary">Save team</button></div>
        </form>
      </Modal> : null}
    </section>
  );
}
