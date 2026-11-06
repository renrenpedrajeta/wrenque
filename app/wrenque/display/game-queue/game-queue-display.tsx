"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { FullscreenIcon, WrenMarkIcon } from "@/app/wrenque/components/icons";
import FitText from "@/app/wrenque/components/fit-text";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { buildDisplayGames, formatGameNumber } from "@/app/wrenque/lib/display";

/* Player-facing Game Queue presentation. It reads the same store as the admin
   dashboard (which stays the source of truth) and shows only the queued games
   and their team assignments — no admin controls, no stats, no live results. */
export default function GameQueueDisplay() {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);
  const games = useMemo(
    () => buildDisplayGames(state, session),
    [state, session],
  );

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    function onChange() {
      setIsFullscreen(document.fullscreenElement !== null);
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
    } else {
      void document.documentElement.requestFullscreen?.();
    }
  }, []);

  const count = games.length;
  const statusText = session
    ? count === 0
      ? "Waiting for the next matchup"
      : `${count} ${count === 1 ? "game" : "games"} in the queue`
    : "No active session";

  return (
    <main className="wq-display" aria-label="Player-facing game queue display">
      <div className="wq-display__inner">
        <header className="wq-display__header">
          <div>
            <p className="wq-display__brand">
              <WrenMarkIcon className="wq-display__brandmark" />
              WrenQue
            </p>
            <p className="wq-display__eyebrow">Up next · Game queue</p>
            <h1 className="wq-display__title">Game Queue</h1>
          </div>
          <div className="wq-display__aside">
            {session ? (
              <span className="wq-display__live">
                <span className="wq-display__livedot" aria-hidden="true" />
                Live queue
              </span>
            ) : null}
            <p className="wq-display__status" role="status">
              {statusText}
            </p>
          </div>
        </header>

        {count === 0 ? (
          <div className="wq-display__empty">
            <h2 className="wq-display__emptytitle">No games queued yet</h2>
            <p className="wq-display__emptytext">
              {session
                ? "Add games from the dashboard — this screen updates automatically."
                : "Start a session on the dashboard to build the queue."}
            </p>
          </div>
        ) : (
          <ol className="wq-display__grid">
            {games.map((game) => (
              <li key={game.id} className="wq-display-game">
                <div className="wq-display-game__head">
                  <span className="wq-display-game__number">
                    Game {formatGameNumber(game.number)}
                  </span>
                  <span className="wq-display-game__label">{game.label}</span>
                </div>
                <div className="wq-display-game__teams">
                  <div className="wq-display-team wq-display-team--a">
                    <p className="wq-display-team__label">Team A</p>
                    <ul className="wq-display-team__players">
                      {game.teamA.map((name, index) => (
                        <li
                          key={`${game.id}-a-${index}`}
                          className="wq-display-team__player"
                        >
                          <FitText maxFontSize={40} minFontSize={18} text={name} />
                        </li>
                      ))}
                    </ul>
                  </div>
                  <span className="wq-display-vs" aria-hidden="true">
                    VS
                  </span>
                  <div className="wq-display-team wq-display-team--b">
                    <p className="wq-display-team__label">Team B</p>
                    <ul className="wq-display-team__players">
                      {game.teamB.map((name, index) => (
                        <li
                          key={`${game.id}-b-${index}`}
                          className="wq-display-team__player"
                        >
                          <FitText maxFontSize={40} minFontSize={18} text={name} />
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <button
        type="button"
        className="wq-display__fs"
        onClick={toggleFullscreen}
        aria-pressed={isFullscreen}
        aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
      >
        <FullscreenIcon className="h-4 w-4" />
        {isFullscreen ? "Exit full screen" : "Full screen"}
      </button>
    </main>
  );
}
