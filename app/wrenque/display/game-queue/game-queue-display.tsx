"use client";

import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SettingSwitch from "@/app/wrenque/components/setting-switch";
import Image from "next/image";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { getCourts, getPlayer } from "@/app/wrenque/lib/store";
import { buildDisplayGames, formatGameNumber } from "@/app/wrenque/lib/display";
import { MatchTimer } from "@/app/wrenque/components/match-timer";
import { ClockIcon, FullscreenIcon } from "@/app/wrenque/components/icons";
import { CameraShutter } from "./camera-shutter";
import {
  cameraShutterConfig,
  holdMs,
  promoAssets,
  type DisplayScreen,
} from "./shutter-config";

const titles = {
  matches: "Current Matches",
  queue: "Game Queue",
  promo: "DinkVision",
};
const order: DisplayScreen[] = ["matches", "queue", "promo"];
const perPage = 3;

export default function GameQueueDisplay({ preview }: { preview: boolean }) {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);
  const games = useMemo(
    () => buildDisplayGames(state, session),
    [state, session],
  );
  const courts = useMemo(
    () => getCourts(session).filter((court) => court.match),
    [session],
  );
  const [screen, setScreen] = useState<DisplayScreen>(preview ? "queue" : "matches");
  const [page, setPage] = useState(0);
  const [destination, setDestination] = useState<{ screen: DisplayScreen; page: number } | null>(null);
  const animating = destination !== null;
  const [ready, setReady] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const [settings, setSettings] = useState(cameraShutterConfig);
  const available = useRef(false);
  const next = games[0];
  const pages = Math.max(
    1,
    Math.ceil((screen === "queue" ? games.length : courts.length) / perPage),
  );
  const visiblePage = Math.min(page, pages - 1);
  const start = visiblePage * perPage;

  useEffect(() => {
    let mounted = true;
    const loading = promoAssets.map((src) => {
      const img = new window.Image();
      img.src = src;
      return img.decode();
    });
    Promise.all(loading)
      .then(() => {
        if (mounted) {
          available.current = true;
          setReady(true);
        }
      })
      .catch((error) =>
        console.warn("Skipping unavailable DinkVision promotion", error),
      );
    function changed() {
      setFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", changed);
    return () => {
      mounted = false;
      document.removeEventListener("fullscreenchange", changed);
    };
  }, []);

  const advance = useCallback(() => {
    if (screen !== "promo" && visiblePage + 1 < pages) {
      setDestination({ screen, page: visiblePage + 1 });
      return;
    }
    const following = order[(order.indexOf(screen) + 1) % order.length]!;
    setDestination({ screen: following === "promo" && !ready ? "matches" : following, page: 0 });
  }, [screen, visiblePage, pages, ready]);
  const capture = useCallback(() => {
    if (!destination) return;
    setScreen(destination.screen === "promo" && !available.current ? "matches" : destination.screen);
    setPage(destination.page);
  }, [destination]);
  const finish = useCallback(() => setDestination(null), []);
  useEffect(() => {
    if (animating || preview) return;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      timer = window.setTimeout(advance, holdMs[screen]);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [screen, animating, preview, advance]);

  return (
    <main className="wq-display" aria-label="Player-facing game queue display">
      <div className="display-stage" data-screen={screen}>
        <div className="display-content">
          <header className="display-head">
            <WrenQueLogo className="display-logo" />
            <h1>{titles[screen]}</h1>
            {screen === "matches" && pages > 1 && (
              <span className="court-page-number" aria-label={`Court slide ${visiblePage + 1} of ${pages}`}>
                {visiblePage + 1} / {pages}
              </span>
            )}
            <button
              type="button"
              aria-pressed={fullscreen}
              onClick={async () => {
                try {
                  if (document.fullscreenElement)
                    await document.exitFullscreen();
                  else await document.documentElement.requestFullscreen();
                } catch (error) {
                  console.warn("Fullscreen unavailable", error);
                }
              }}
            >
              <FullscreenIcon className="size-5" />
              {fullscreen ? "Exit full screen" : "Full screen"}
            </button>
          </header>
          {screen === "queue" &&
            (games.length ? (
              <div className="queue-list">
                <div className="queue-row queue-labels">
                  <span>Queue</span>
                  <span>Team A</span>
                  <span>Team B</span>
                  <span>Status</span>
                </div>
                {games.slice(start, start + perPage).map((game) => (
                  <div className="queue-row" key={game.id}>
                    <b
                      className={
                        "queue-tag " + (game.number === 1 ? "primary" : "")
                      }
                    >
                      Game {formatGameNumber(game.number)}
                    </b>
                    <strong>{game.teamA.join(" + ")}</strong>
                    <strong>{game.teamB.join(" + ")}</strong>
                    <b className="queue-status">
                      {game.number === 1 ? "Get ready »" : "Waiting"}
                    </b>
                  </div>
                ))}
              </div>
            ) : (
              <div className="display-empty">
                <h2>No games queued yet</h2>
                <p>
                  {session
                    ? "New matchups appear here automatically."
                    : "Start a session on the dashboard to build the queue."}
                </p>
              </div>
            ))}
          {screen === "matches" &&
            (courts.length ? (
              <div className="display-courts">
                {courts.slice(start, start + perPage).map(
                  ({ id, number, match }) =>
                    match && (
                      <article key={id} className="active-court">
                        <header>
                          <h2>Court {String(number).padStart(2, "0")}</h2>
                          <span className="court-clock"><ClockIcon className="size-[1em]" /><MatchTimer startedAt={match.startedAt} /></span>
                        </header>
                        <div className="court-surface">
                          <div className="court-lines" aria-hidden="true" />
                          {[match.teamA, match.teamB].map((team, index) => (
                            <div className="court-side" key={index} aria-label={index === 0 ? "Team A" : "Team B"} role="group">
                              {team.map(player => {
                                const name = getPlayer(state, player)?.name ?? "Unknown player";
                                return <span key={player} style={{fontSize: `min(11cqh, 17cqw, ${155 / Math.max(1, name.length)}cqw)`}}>{name}</span>;
                              })}
                            </div>
                          ))}
                          <div className="court-net"><b>VS</b></div>
                        </div>
                      </article>
                    ),
                )}
              </div>
            ) : (
              <div className="display-empty">
                <h2>No matches on court</h2>
                <p>Active courts appear here when play begins.</p>
              </div>
            ))}
          {screen === "promo" && (
            <div className="display-promo">
              <div className="promo-copy">
                <Image
                  unoptimized
                  src={promoAssets[1]}
                  width={600}
                  height={200}
                  alt="DinkVision"
                />
                <h2>
                  Your game,
                  <br />
                  <em>on replay.</em>
                </h2>
                <p>Tap Record on the courtside tablet.</p>
                <div className="promo-contact">
                  <Image
                    unoptimized
                    src={promoAssets[2]}
                    alt="QR code for DinkVision on Facebook"
                    width={160}
                    height={160}
                  />
                  <span>
                    Scan to inquire
                    <br />
                    on Facebook.
                  </span>
                </div>
              </div>
              <div className="promo-camera">
                <Image
                  unoptimized
                  src={promoAssets[0]}
                  fill
                  alt="Wall-mounted camera overlooking a purple pickleball court"
                  onError={() => {
                    available.current = false;
                    setReady(false);
                    setScreen("matches");
                    finish();
                  }}
                />
                {!animating && (
                  <b className="rec">
                    <i
                      style={{
                        animationDuration: settings.recordingBlinkMs + "ms",
                      }}
                    />{" "}
                    REC
                  </b>
                )}
              </div>
            </div>
          )}
          <div className="display-progress" aria-label={titles[screen]}>
            {order.map((s) => (
              <i key={s} data-current={s === screen} />
            ))}
          </div>
        </div>
        {animating && (
          <CameraShutter
            settings={settings}
            onCapture={capture}
            onFinish={finish}
          />
        )}
      </div>
      <footer className="display-banner">
        <b>Up next</b>
        {next ? (
          <>
            <span>Game {formatGameNumber(next.number)}</span>
            <strong>
              {next.teamA.join(" + ")} <i>vs</i> {next.teamB.join(" + ")}
            </strong>
          </>
        ) : (
          <span>Waiting for the next matchup</span>
        )}
      </footer>
      {process.env.NODE_ENV === "development" && preview && (
        <fieldset className="display-preview" disabled={animating}>
          <legend>Shutter preview</legend>
          <button onClick={advance}>Play next transition</button>
          {(["speed", "baseCloseMs", "baseOpenMs"] as const).map((key) => (
            <label key={key}>
              {
                {
                  speed: "Speed multiplier",
                  baseCloseMs: "Base close (ms)",
                  baseOpenMs: "Base open (ms)",
                }[key]
              }
              <input
                type="number"
                min={key === "speed" ? 0.1 : 100}
                max={key === "speed" ? 2 : 2000}
                step={key === "speed" ? 0.05 : 1}
                value={settings[key]}
                onChange={(e) => {
                  const value = e.target.valueAsNumber;
                  if (Number.isFinite(value))
                    setSettings({
                      ...settings,
                      [key]: Math.max(
                        Number(e.target.min),
                        Math.min(Number(e.target.max), value),
                      ),
                    });
                }}
              />
            </label>
          ))}
          {(["autofocus", "flash"] as const).map((key) => (
            <SettingSwitch
              key={key}
              label={key === "autofocus" ? "Autofocus" : "Flash"}
              showLabel
              checked={settings[key]}
              onChange={(checked) => setSettings({ ...settings, [key]: checked })}
            />
          ))}
        </fieldset>
      )}
    </main>
  );
}
