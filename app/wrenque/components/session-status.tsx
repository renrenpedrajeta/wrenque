"use client";

import { ClockIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

function describeActiveCourts(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is currently active.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are currently active.`;
  const head = names.slice(0, -1).join(", ");
  return `${head}, and ${names[names.length - 1]} are currently active.`;
}

export default function SessionStatus() {
  const { state, getActiveSession, getLiveMatches, getCourts, getWaitingPlayerIds } =
    useWrenQue();
  const session = getActiveSession(state);
  if (!session) return null;

  const waitingCount = getWaitingPlayerIds(session).length;
  const liveMatches = getLiveMatches(session);
  const activeCourtNames = getCourts(session)
    .filter((court) => court.match)
    .map((court) => court.name);
  const inProgress = liveMatches.length > 0;

  return (
    <section aria-labelledby="session-status-title" className="wq-card flex flex-col p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="wq-eyebrow">Upcoming</p>
          <h2 id="session-status-title" className="wq-title mt-1">
            Session status
          </h2>
        </div>
        <span className="h-2 w-2 rounded-full bg-wq-green" />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-8 text-center">
        {inProgress ? (
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#e3f1e8] text-wq-green-deep">
            <span className="wq-live-dot" />
          </span>
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
            <ClockIcon className="h-5 w-5" />
          </span>
        )}
        <h3 className="mt-1 text-base font-bold text-wq-ink">
          {inProgress
            ? `${liveMatches.length} ${
                liveMatches.length === 1 ? "game" : "games"
              } in progress`
            : "No game in progress"}
        </h3>
        <p className="max-w-[19rem] text-sm leading-relaxed text-wq-ink-soft">
          {inProgress
            ? describeActiveCourts(activeCourtNames)
            : waitingCount > 0
              ? `${waitingCount} ${
                  waitingCount === 1 ? "player" : "players"
                } waiting — pick 4 to start a game on an available court.`
              : "No players in the queue yet. Check in players to get ready for a game."}
        </p>
      </div>
    </section>
  );
}