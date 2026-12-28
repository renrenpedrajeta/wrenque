"use client";

import { useContext, useEffect, useState, type ReactNode } from "react";

import type { Score } from "../lib/local-pairing-client";
import { Handoff, PikolLiveScore, ScoreStatus } from "./pikol-live-score";
import { CourtIcon } from "@/app/wrenque/components/icons";
import { MatchTimer } from "@/app/wrenque/components/match-timer";
import StartGameModal from "@/app/wrenque/components/start-game-modal";
import PikolQrModal, { CourtConnections, useCourtConnections } from "@/app/wrenque/components/pikol-qr-modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import { cancelVoiceAnnouncement, formatMatchAnnouncement, shouldShowAnnounceButton, speakMatchAnnouncement } from "@/app/wrenque/lib/voice-announcer";
import type { CourtInfo } from "@/app/wrenque/lib/store";

function CourtTopRow({
  court,
  status,
  integrationEnabled,
  onConnect,
}: {
  court: CourtInfo;
  status: ReactNode;
  integrationEnabled: boolean;
  onConnect: (courtId: string) => void;
}) {
  const access = useContext(CourtConnections).find(row => row.court === court.id);
  return (
    <div
      className={
        integrationEnabled
          ? "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"
          : "flex items-center justify-between gap-2"
      }
    >
      <h3 className="truncate text-base font-bold text-wq-ink">{court.name}</h3>
      {integrationEnabled ? (
        <button
          type="button"
          className="wq-btn wq-btn-soft px-2.5 py-1.5 text-xs"
          onClick={() => onConnect(court.id)}
          aria-label={`${access?.name ?? "Connect KitchenScore"} · ${court.name}` }
        >
          <span className="max-w-32 truncate">{access ? (access.status === "pending" ? "Review · " : "✓ ") + access.name : "Connect QR"}</span>
        </button>
      ) : null}
      <span className={integrationEnabled ? "justify-self-end" : ""}>
        {status}
      </span>
    </div>
  );
}

function AvailableCourtCard({
  court,
  integrationEnabled,
  onConnect,
}: {
  court: CourtInfo;
  integrationEnabled: boolean;
  onConnect: (courtId: string) => void;
}) {
  return (
    <article className="wq-card flex flex-col p-4">
      <CourtTopRow
        court={court}
        integrationEnabled={integrationEnabled}
        onConnect={onConnect}
        status={
          <span className="wq-badge wq-badge-idle">
            <span className="h-1.5 w-1.5 rounded-full bg-[#a6adc2]" />
            Available
          </span>
        }
      />

      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
          <CourtIcon className="h-6 w-6" />
        </span>
        <p className="text-sm font-medium text-wq-ink-soft">
          Ready for next game
        </p>
      </div>

      <div>
        <StartCourtButton court={court} />
      </div>
    </article>
  );
}

function StartCourtButton({ court }: { court: CourtInfo }) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <button
        type="button"
        className="wq-btn wq-btn-primary w-full"
        onClick={() => setPicking(true)}
      >
        Start game
      </button>
      {picking ? (
        <StartGameModal court={court} onClose={() => setPicking(false)} />
      ) : null}
    </>
  );
}

function TeamNames({
  label,
  playerIds,
  state,
  getPlayer,
}: {
  label: string;
  playerIds: string[];
  state: ReturnType<typeof useWrenQue>["state"];
  getPlayer: ReturnType<typeof useWrenQue>["getPlayer"];
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-wq-ink-mute">
        {label}
      </p>
      <ol className="mt-1 space-y-0.5">
        {playerIds.map((playerId) => {
          const player = getPlayer(state, playerId);
          return (
            <li
              key={playerId}
              className="truncate text-sm font-medium text-wq-ink"
            >
              {player ? player.name : "—"}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function LiveCourtCard({
  court,
  integrationEnabled,
  voiceEnabled,
  pairingReady, suspended,
  onConnect,
}: {
  court: CourtInfo;
  integrationEnabled: boolean;
  voiceEnabled: boolean;
  pairingReady: boolean; suspended?:Score;
  onConnect: (courtId: string) => void;
}) {
  const { state, getPlayer, getActiveSession, completeGame, cancelGame, resolveKingQueenActivePlayerRemoval, resolveKingQueenMatch } = useWrenQue();
  const [removalPlayerId, setRemovalPlayerId] = useState("");
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [confirmKingQueenResolution, setConfirmKingQueenResolution] = useState(false);
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const match = court.match;
  const session = getActiveSession(state);
  const request=useContext(CourtConnections).find(row=>row.court===court.id);
  const controller=request?.status==="approved"?request:undefined;
  const held=integrationEnabled && !controller && suspended && suspended.id===match?.id?suspended:undefined;
  const controlled=integrationEnabled && controller && !match?.kingQueenAssignmentId;
  const announcementOwner = match && session
    ? `${session.id}:${match.id}:${match.startedAt}:${match.teamA.join(",")}:${match.teamB.join(",")}`
    : "";
  useEffect(() => () => {
    if (announcementOwner) cancelVoiceAnnouncement(announcementOwner);
  }, [announcementOwner, voiceEnabled]);
  if (!match) return null;
  const kingQueenAssignment = match.kingQueenAssignmentId
    ? session?.kingQueenAssignments?.find((item) => item.id === match.kingQueenAssignmentId && item.status === "playing")
    : undefined;

  return (
    <article className="wq-card overflow-hidden">
      <header className="border-b border-wq-border px-4 py-3">
        <CourtTopRow
          court={court}
          integrationEnabled={integrationEnabled}
          onConnect={onConnect}
          status={
            <span className="wq-badge wq-badge-live">
              <span className="wq-live-dot" />
              {held?<ScoreStatus score={held}/>:controlled ? <ScoreStatus score={controller.match?.id===match.id?controller.match:undefined}/> : <>LIVE{" "}<MatchTimer startedAt={match.startedAt} className="tabular-nums" /></>}
            </span>
          }
        />
      </header>

      <div className="p-4">
        {shouldShowAnnounceButton(voiceEnabled, true) ? (
          <div className="mb-4">
            <button
              type="button"
              className="wq-btn wq-btn-soft"
              onClick={() => {
                const nameOf = (playerId: string) => getPlayer(state, playerId)?.name ?? "Unknown player";
                const text = formatMatchAnnouncement(
                  court.name,
                  match.teamA.map(nameOf),
                  match.teamB.map(nameOf),
                );
                const result = speakMatchAnnouncement(
                  announcementOwner,
                  text,
                  session?.voiceMatchAnnouncerVoice === "voice2" ? "voice2" : "voice1",
                );
                setAnnouncementMessage(
                  result === "unsupported"
                    ? "Speech announcements are not supported by this browser."
                    : result === "error"
                      ? "The announcement could not be played."
                      : "",
                );
              }}
            >
              Announce
            </button>
            {announcementMessage ? <p role="status" className="mt-2 text-xs text-wq-ink-mute">{announcementMessage}</p> : null}
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <TeamNames
            label={match.kingQueenTeamANames ? `Holder · ${match.kingQueenTeamANames}` : "Team A"}
            playerIds={match.teamA}
            state={state}
            getPlayer={getPlayer}
          />
          <span className="shrink-0 rounded-full bg-[#eceef5] px-2 py-0.5 text-xs font-bold tracking-wider text-wq-ink-soft">
            VS
          </span>
          <TeamNames
            label={match.kingQueenTeamBNames ? `Challenger · ${match.kingQueenTeamBNames}` : "Team B"}
            playerIds={match.teamB}
            state={state}
            getPlayer={getPlayer}
          />
        </div>

        {held && session && <Handoff session={session} court={court.id} score={held} onConnect={()=>onConnect(court.id)}/>}
        {integrationEnabled && (!pairingReady || request?.status==="pending") ? <p className="mt-4 text-center text-sm text-wq-ink-soft">Checking umpire access…</p> : controlled && session ? <PikolLiveScore key={match.id} access={controller} session={session} matchId={match.id}/> : held?.status==="result_pending"?null:<>
        {(!held || held.manual || held.status==="assigned" || held.winner!==null) && <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            className="wq-btn wq-btn-win-a"
            onClick={() => completeGame(match.id, "A")}
          >
            Team A&nbsp;wins
          </button>
          <button
            type="button"
            className="wq-btn wq-btn-win-b"
            onClick={() => completeGame(match.id, "B")}
          >
            Team B&nbsp;wins
          </button>
        </div>}

        {!(!KING_QUEEN_AVAILABLE && (match.kingQueenTeamAId || match.kingQueenTeamBId || match.kingQueenAssignmentId)) ? <button
          type="button"
          className="wq-btn wq-btn-ghost mt-2 w-full"
          onClick={() => cancelGame(match.id)}
        >
          Cancel game
        </button> : null}

        </>}

        {KING_QUEEN_AVAILABLE && match.kingQueenTeamAId && match.kingQueenTeamBId ? (
          <div className="mt-3 rounded-lg border border-[#ead6b4] bg-[#fffaf0] p-3">
            <p className="text-sm font-semibold text-wq-ink">Administrative resolution</p>
            <p className="mt-1 text-xs text-wq-ink-soft">Void this match without recording a winner. The holder keeps the court and the challenger returns to the front of this court’s queue.</p>
            {!confirmKingQueenResolution ? <button type="button" className="wq-btn wq-btn-ghost mt-2" onClick={() => setConfirmKingQueenResolution(true)}>Review resolution</button> : (
              <div role="alertdialog" aria-label="Confirm King and Queen match resolution" className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className="wq-btn wq-btn-primary" onClick={() => { resolveKingQueenMatch(match.id); setConfirmKingQueenResolution(false); }}>Void match and keep rotation</button>
                <button type="button" className="wq-btn wq-btn-ghost" onClick={() => setConfirmKingQueenResolution(false)}>Continue match</button>
              </div>
            )}
          </div>
        ) : null}

        {KING_QUEEN_AVAILABLE && kingQueenAssignment ? (
          <div className="mt-3 rounded-lg border border-wq-border bg-[#fafbfe] p-3">
            <p className="text-sm font-semibold text-wq-ink">Remove a player from King &amp; Queen</p>
            <p className="mt-1 text-xs text-wq-ink-soft">An active game continues unless you explicitly resolve this removal. Confirming will void this match and return all four players to the end of Main Waiting Queue.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <label className="sr-only" htmlFor={`remove-kq-active-${match.id}`}>Select a player to remove from King &amp; Queen</label>
              <select id={`remove-kq-active-${match.id}`} className="min-w-48 flex-1 rounded-lg border border-wq-border bg-white px-3 py-2 text-sm" value={removalPlayerId} onChange={(event) => { setRemovalPlayerId(event.target.value); setConfirmRemoval(false); }}>
                <option value="">Select a player</option>
                {kingQueenAssignment.selectedPlayerIds.map((playerId) => <option key={playerId} value={playerId}>{getPlayer(state, playerId)?.name ?? "Unknown player"}</option>)}
              </select>
              <button type="button" className="wq-btn wq-btn-ghost" disabled={!removalPlayerId} onClick={() => setConfirmRemoval(true)}>Review removal</button>
            </div>
            {confirmRemoval && removalPlayerId ? (
              <div role="alertdialog" aria-label="Confirm removal from an active King and Queen game" className="mt-3 rounded-lg border border-[#ead6b4] bg-[#fffaf0] p-3">
                <p className="text-sm text-wq-ink">This will void the active match, retain its history, and return all four players to Main Waiting Queue. Continue only if this game should not be completed normally.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="wq-btn wq-btn-primary" onClick={() => { resolveKingQueenActivePlayerRemoval(match.id, removalPlayerId); setRemovalPlayerId(""); setConfirmRemoval(false); }}>Void match and remove player</button>
                  <button type="button" className="wq-btn wq-btn-ghost" onClick={() => setConfirmRemoval(false)}>Keep game active</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function LiveCourts() {
  const { state, getActiveSession, getCourts } = useWrenQue();
  const session = getActiveSession(state);
  const integrationEnabled = session?.pikolScoreIntegrationEnabled === true;
  const pairing = useCourtConnections(integrationEnabled ? session : null);
  const voiceEnabled = session?.voiceMatchAnnouncerEnabled === true;
  const [qrCourtId, setQrCourtId] = useState<string | null>(null);

  useEffect(() => {
    if (!integrationEnabled) {
      /* This synchronizes local modal state with the persisted session setting.
         Hiding the modal alone would let the old court selection reappear if
         the integration is turned back on in another tab. */
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQrCourtId(null);
    }
  }, [session?.id, integrationEnabled]);

  if (!session) return null;

  const courts = getCourts(session);
  const liveCount = courts.filter((court) => court.match).length;

  return (
    <CourtConnections.Provider value={pairing.rows}>
    <section aria-labelledby="live-courts-title">
      {integrationEnabled && pairing.error && <p role="alert">{pairing.error} Connection status may be outdated.</p>}
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id="live-courts-title" className="wq-title">
          Live courts
        </h2>
        <span className="text-sm text-wq-ink-mute">
          {liveCount} of {session.courtCount} in use
        </span>
      </div>
      <div className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
        {courts.map((court) =>
          court.match ? (
            <LiveCourtCard
              key={court.id}
              court={court}
              integrationEnabled={integrationEnabled}
              voiceEnabled={voiceEnabled}
              pairingReady={pairing.ready} suspended={pairing.suspended?.find(item=>item.court===court.id)?.match}
              onConnect={setQrCourtId}
            />
          ) : (
            <AvailableCourtCard
              key={court.id}
              court={court}
              integrationEnabled={integrationEnabled}
              onConnect={setQrCourtId}
            />
          ),
        )}
      </div>
      {integrationEnabled && qrCourtId ? (
        <PikolQrModal
          key={`${session.id}:${qrCourtId}:${pairing.rows.find(r=>r.court===qrCourtId)?.ref ?? ""}`}
          session={session} court={qrCourtId} update={pairing.update}
          onClose={() => setQrCourtId(null)}
        />
      ) : null}
    </section>
    </CourtConnections.Provider>
  );
}
