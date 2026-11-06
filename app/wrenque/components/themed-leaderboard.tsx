"use client";

import { CrownIcon } from "@/app/wrenque/components/icons";
import { formatSessionDate } from "@/app/wrenque/lib/leaderboard-export";
import {
  leaderboardThemeVars,
  type LeaderboardTheme,
} from "@/app/wrenque/lib/leaderboard-themes";
import { formatWinRate, type RankedPlayer } from "@/app/wrenque/lib/rankings";
import type { Session } from "@/app/wrenque/lib/store";

/* Themed presentation of the session leaderboard used both on screen and as
   the source spec for the exported screenshot. Ranking data arrives as
   `rows` from `getSessionLeaderboard` and is never recomputed here. */

function podiumFor(rank: number): "gold" | "silver" | "bronze" | undefined {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return undefined;
}

export default function ThemedLeaderboard({
  theme,
  session,
  rows,
  completedCount,
}: {
  theme: LeaderboardTheme;
  session: Session;
  rows: RankedPlayer[];
  completedCount: number;
}) {
  const players = `${rows.length} ${rows.length === 1 ? "player" : "players"}`;
  const matches = `${completedCount} ${
    completedCount === 1 ? "match" : "matches"
  }`;

  return (
    <section
      className="wq-lb"
      style={leaderboardThemeVars(theme)}
      aria-label={`${session.name} leaderboard`}
    >
      <header className="wq-lb__head">
        <div className="wq-lb__headmain">
          <p className="wq-lb__eyebrow">Session leaderboard</p>
          <h2 className="wq-lb__title">{session.name}</h2>
          <p className="wq-lb__meta">
            {formatSessionDate(session.createdAt)} · {session.format} ·{" "}
            {players} · {matches} played
          </p>
        </div>
        <span className="wq-lb__chip">
          <CrownIcon className="h-3.5 w-3.5" />
          Rank 1
        </span>
      </header>

      {rows.length > 0 ? (
        <>
          <div className="wq-lb__cols" aria-hidden="true">
            <span>Rank</span>
            <span>Player</span>
            <span>W</span>
            <span>L</span>
            <span>Win %</span>
          </div>
          <ol className="wq-lb__list">
            {rows.map((row) => (
              <li
                key={row.playerId}
                className="wq-lb__row"
                data-rank={row.rank}
              >
                <span className="wq-lb__rank" data-podium={podiumFor(row.rank)}>
                  {row.rank}
                </span>
                <span className="wq-lb__name-wrap">
                  <span className="wq-lb__name" title={row.name}>
                    {row.name}
                  </span>
                  {row.rank === 1 ? (
                    <CrownIcon
                      className="wq-lb__crown h-4 w-4"
                      aria-hidden="true"
                    />
                  ) : null}
                  {row.tieBreakReason ? (
                    <span className="wq-lb__tiebreak">
                      {row.tieBreakReason}
                    </span>
                  ) : null}
                </span>
                <span className="wq-lb__win">{row.wins}</span>
                <span className="wq-lb__loss">{row.losses}</span>
                <span className="wq-lb__rate">{formatWinRate(row.winRate)}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="wq-lb__empty">
          Finish a game to build the rankings for this session.
        </p>
      )}
    </section>
  );
}
