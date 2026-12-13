"use client";

import { useState } from "react";

import AddPlayerModal from "@/app/wrenque/components/add-player-modal";
import AppShell from "@/app/wrenque/components/app-shell";
import DashboardHeader from "@/app/wrenque/components/dashboard-header";
import EndSessionModal from "@/app/wrenque/components/end-session-modal";
import GameQueue from "@/app/wrenque/components/game-queue";
import KingQueenQueue from "@/app/wrenque/components/king-queen-queue";
import LiveCourts from "@/app/wrenque/components/live-courts";
import MatchHistory from "@/app/wrenque/components/match-history";
import Rankings from "@/app/wrenque/components/rankings";
import SessionNotice from "@/app/wrenque/components/session-notice";
import SessionStatus from "@/app/wrenque/components/session-status";
import StartSessionModal from "@/app/wrenque/components/start-session-modal";
import SummaryCards from "@/app/wrenque/components/summary-cards";
import WaitingQueue from "@/app/wrenque/components/waiting-queue";
import LockInPartners from "@/app/wrenque/components/lock-in-partners";
import TournamentTeamRegistrationModal from "@/app/wrenque/components/tournament-team-registration-modal";
import TournamentTeamsPanel from "@/app/wrenque/components/tournament-teams-panel";
import { KING_QUEEN_AVAILABLE } from "@/app/wrenque/lib/feature-availability";
import {
  CourtIcon,
  UsersIcon,
  WrenMarkIcon,
} from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { getServerOperationalMode } from "@/app/wrenque/lib/store";

function StartHero({ onStart }: { onStart: () => void }) {
  return (
    <section
      aria-labelledby="start-session-title"
      className="wq-card flex flex-col items-center gap-4 p-8 text-center sm:p-12"
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#8a70ff,#5a3ad9)] text-white shadow-[0_10px_24px_rgb(108_76_241/0.32)]">
        <WrenMarkIcon className="h-7 w-7" />
      </span>
      <div>
        <h2 id="start-session-title" className="text-xl font-bold tracking-tight text-wq-ink sm:text-2xl">
          Start a new open play session
        </h2>
        <p className="mx-auto mt-2 max-w-[26rem] text-sm leading-relaxed text-wq-ink-soft">
          Create a session, check in players, and build the waiting queue. Match
            records remain saved {getServerOperationalMode() ? "to the selected venue" : "in this browser for the selected venue"}.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-6 text-sm text-wq-ink-soft">
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eceef5] text-wq-ink-soft">
            <UsersIcon className="h-4 w-4" />
          </span>
          Doubles format
        </span>
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eceef5] text-wq-ink-soft">
            <CourtIcon className="h-4 w-4" />
          </span>
          Pick your courts
        </span>
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eceef5] text-wq-ink-soft">
            <WrenMarkIcon className="h-4 w-4" />
          </span>
            {getServerOperationalMode() ? "Venue data is server-backed" : "Venue data stays in this browser"}
        </span>
      </div>
      <button type="button" className="wq-btn wq-btn-primary px-6 py-2.5 text-base" onClick={onStart}>
        Start session
      </button>
    </section>
  );
}

export default function WrenQueApp({ ended }: { ended?: string } = {}) {
  const { state, getActiveSession } = useWrenQue();
  const [startOpen, setStartOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [tournamentTeamOpen, setTournamentTeamOpen] = useState(false);

  const session = getActiveSession(state);
  const tournamentRegistration = !!session?.tournament;

  return (
    <AppShell>
      {ended && session?.tournamentArchives?.at(-1)?.termination.tournamentId === ended && !session.tournament &&
        <p role="status" className="rounded-lg border border-wq-border bg-white p-3 text-wq-ink">Tournament ended successfully. Completed results have been preserved.</p>}
      <DashboardHeader
        onStartSession={() => setStartOpen(true)}
        onAddPlayer={() => setAddOpen(true)}
        onAddTeam={() => setTournamentTeamOpen(true)}
        onEndSession={() => setEndOpen(true)}
        tournamentRegistration={tournamentRegistration}
      />

      {session ? (
        tournamentRegistration ? (
          <TournamentTeamsPanel onAddTeam={() => setTournamentTeamOpen(true)} />
        ) : (
        <>
          <SessionNotice />
          <SummaryCards />
          <LiveCourts />
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <GameQueue />
            </div>
            <div className="space-y-6">
              <SessionStatus />
              {session.lockInPartnersEnabled === true ? <LockInPartners /> : null}
            </div>
          </div>
          <WaitingQueue onAddPlayer={() => setAddOpen(true)} />
          {KING_QUEEN_AVAILABLE && session.kingQueenEnabled !== false ? <KingQueenQueue /> : null}
          <Rankings />
          <MatchHistory />
        </>
        )
      ) : (
        <StartHero onStart={() => setStartOpen(true)} />
      )}

      {startOpen ? (
        <StartSessionModal onClose={() => setStartOpen(false)} />
      ) : null}
      {addOpen ? <AddPlayerModal onClose={() => setAddOpen(false)} /> : null}
      {tournamentTeamOpen ? <TournamentTeamRegistrationModal onClose={() => setTournamentTeamOpen(false)} /> : null}
      {endOpen ? <EndSessionModal onClose={() => setEndOpen(false)} /> : null}
    </AppShell>
  );
}
