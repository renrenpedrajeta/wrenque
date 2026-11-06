"use client";

import { PlusIcon, PowerIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

export default function DashboardHeader({
  onStartSession,
  onAddPlayer,
  onEndSession,
}: {
  onStartSession: () => void;
  onAddPlayer: () => void;
  onEndSession: () => void;
}) {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);

  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1b2036] sm:text-3xl">
          {session ? session.name : "WrenQue Dashboard"}
        </h1>
        <p className="mt-1 text-sm text-wq-ink-soft">
          {session
            ? `${session.format} · ${session.playerIds.length} ${
                session.playerIds.length === 1 ? "player" : "players"
              } · ${session.courtCount} ${
                session.courtCount === 1 ? "court" : "courts"
              }`
            : "No active session — start one to begin open play."}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 hidden items-center gap-2 text-sm font-medium text-wq-ink-soft lg:inline-flex">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#eceef5] text-[0.7rem] font-bold text-wq-ink-soft">
            RP
          </span>
          Local organizer
        </span>

        {session ? (
          <>
            <button type="button" className="wq-btn wq-btn-ghost" onClick={onAddPlayer}>
              <PlusIcon className="h-4 w-4" />
              Add player
            </button>
            <button type="button" className="wq-btn wq-btn-primary" onClick={onEndSession}>
              <PowerIcon className="h-4 w-4" />
              End session
            </button>
          </>
        ) : (
          <button
            type="button"
            className="wq-btn wq-btn-primary"
            onClick={onStartSession}
          >
            <PlusIcon className="h-4 w-4" />
            Start session
          </button>
        )}
      </div>
    </header>
  );
}