"use client";

import Link from "next/link";
import { logoutAction } from "@/app/auth/actions";
import { PlusIcon, PowerIcon } from "@/app/wrenque/components/icons";
import { OperationalSyncStatus } from "@/app/wrenque/components/operational-sync-status";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

export default function DashboardHeader({
  onStartSession,
  onAddPlayer,
  onAddTeam,
  onEndSession,
  tournamentRegistration,
}: {
  onStartSession: () => void;
  onAddPlayer: () => void;
  onAddTeam?: () => void;
  onEndSession: () => void;
  tournamentRegistration?: boolean;
}) {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);
  const tournamentTeams = session?.tournament?.schemaVersion === 2 ? session.tournament.teams : [];
  const tournamentPlayerCount = new Set(tournamentTeams.flatMap((team) => team.playerIds)).size;

  return (
    <>
    <header className="border-b-2 border-wq-ink pb-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1b2036] sm:text-3xl">
          {session ? session.name : "WrenQue Dashboard"}
        </h1>
        <p className="mt-1 text-sm text-wq-ink-soft">
          {session
            ? tournamentRegistration
              ? `${session.tournament?.lifecycle === "round-robin" ? "Round Robin" : session.format} · ${tournamentTeams.length} ${tournamentTeams.length === 1 ? "team" : "teams"} · ${tournamentPlayerCount} ${tournamentPlayerCount === 1 ? "player" : "players"} · ${session.courtCount} ${session.courtCount === 1 ? "court" : "courts"}`
              : `${session.format} · ${session.playerIds.length} ${
                  session.playerIds.length === 1 ? "player" : "players"
                } · ${session.courtCount} ${
                  session.courtCount === 1 ? "court" : "courts"
                }`
            : "No active session — start one to begin open play."}
        </p>
      </div>

      <div className="flex w-full min-w-0 flex-col items-start gap-2 sm:w-auto sm:items-end">
        <nav aria-label="Dashboard navigation" className="flex max-w-full flex-wrap items-center justify-start gap-x-3 gap-y-1 text-xs font-medium text-wq-ink-soft md:hidden">
          <Link className="whitespace-nowrap hover:text-wq-ink" href="/wrenque/match-history">Match history</Link>
          <Link className="whitespace-nowrap hover:text-wq-ink" href="/wrenque/settings">Settings</Link>
          <form action={logoutAction}>
            <button className="wq-btn wq-btn-ghost px-2.5 py-1 text-xs" type="submit">Sign out</button>
          </form>
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 hidden items-center gap-2 text-sm font-medium text-wq-ink-soft lg:inline-flex">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-wq-purple-soft text-[0.7rem] font-bold text-wq-ink-soft">RP</span>
            Local organizer
          </span>
          {session ? (
            <>
              {session.tournament?.lifecycle !== "round-robin" && <button type="button" className="wq-btn wq-btn-primary" onClick={tournamentRegistration ? onAddTeam : onAddPlayer}>
                <PlusIcon className="h-4 w-4" />
                {tournamentRegistration ? "Add Teams" : "Add player"}
              </button>}
              {session.tournament?.lifecycle === "round-robin" ? <span className="wq-badge wq-badge-soft">Tournament Mode</span> : <button type="button" className="wq-btn wq-btn-ghost disabled:cursor-not-allowed disabled:opacity-60" onClick={onEndSession} disabled={tournamentRegistration} title={tournamentRegistration ? "Turn off Tournament Mode in Settings before ending this session." : undefined}>
                <PowerIcon className="h-4 w-4" />
                End session
              </button>}
            </>
          ) : (
            <button type="button" className="wq-btn wq-btn-primary" onClick={onStartSession}>
              <PlusIcon className="h-4 w-4" />
              Start session
            </button>
          )}
        </div>
      </div>
    </header>
    <OperationalSyncStatus />
    </>
  );
}
