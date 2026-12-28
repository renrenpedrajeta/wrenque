"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { ArrowRightIcon, CrownIcon, TrophyIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import {
  formatWinRate,
  getAllTimeRankings,
  getSessionRankings,
  type RankedPlayer,
} from "@/app/wrenque/lib/rankings";

const MEDALS = ["🥇", "🥈", "🥉"];

/* Medals follow the final display position: 1 gold, 2 silver, 3 bronze. */
function RankBadge({ rank }: { rank: number }) {
  if (rank >= 1 && rank <= 3) {
    return <span className="text-base">{MEDALS[rank - 1]}</span>;
  }
  return (
    <span className="font-wq-mono text-sm text-wq-ink-soft">{rank}</span>
  );
}

function RankedTable({ rows }: { rows: RankedPlayer[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[36rem] border-collapse">
        <thead>
          <tr>
            <th scope="col" className="wq-th w-14">Rank</th>
            <th scope="col" className="wq-th">Player</th>
            <th scope="col" className="wq-th text-right">W</th>
            <th scope="col" className="wq-th text-right">L</th>
            <th scope="col" className="wq-th text-right">Win rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.playerId} className="wq-row">
              <td className="wq-td">
                <RankBadge rank={row.rank} />
              </td>
              <td className="wq-td font-semibold text-wq-ink">
                <span className="wq-rank-name">
                  {row.name}
                  {row.rank === 1 ? (
                    <span role="img" aria-label="crown" className="ml-1.5 align-[-1px]">
                      👑
                    </span>
                  ) : null}
                  {row.tieBreakReason ? (
                    <span className="wq-tiebreak">{row.tieBreakReason}</span>
                  ) : null}
                </span>
              </td>
              <td className="wq-td text-right font-wq-mono text-sm tabular-nums text-wq-ink-soft">
                {row.wins}
              </td>
              <td className="wq-td text-right font-wq-mono text-sm tabular-nums text-wq-ink-soft">
                {row.losses}
              </td>
              <td className="wq-td text-right font-wq-mono text-sm tabular-nums text-wq-ink-soft">
                {formatWinRate(row.winRate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
        <TrophyIcon className="h-5 w-5" />
      </span>
      <h3 className="mt-1 text-base font-bold text-wq-ink">No completed games yet.</h3>
      <p className="max-w-[22rem] text-sm leading-relaxed text-wq-ink-soft">
        Finish a game to start building the rankings.
      </p>
    </div>
  );
}

export default function Rankings() {
  const { state, getActiveSession } = useWrenQue();
  const [mode, setMode] = useState<"session" | "allTime">("session");

  const session = getActiveSession(state);

  const rows = useMemo(() => {
    if (!session) return [];
    return mode === "session"
      ? getSessionRankings(state, session.id)
      : getAllTimeRankings(state);
  }, [session, state, mode]);

  const completedCount = useMemo(() => {
    if (!session) return 0;
    const source =
      mode === "session"
        ? session.matches
        : state.sessions.flatMap((candidate) => candidate.matches);
    return source.filter(
      (match) =>
        match.status === "completed" &&
        (match.winner === "A" || match.winner === "B"),
    ).length;
  }, [session, state, mode]);

  const isEmpty = completedCount === 0 || rows.length === 0;

  return (
    <section id="rankings" aria-labelledby="rankings-title">
      <h2 id="rankings-title" className="wq-title board-heading">Rankings</h2>
      <div className="board-panel">
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-3 bg-wq-purple-soft px-4 py-3">
          <div className="flex rounded-lg border border-wq-border bg-[#fafbfe] p-0.5">
            <button
              type="button"
              className={`wq-btn px-3 py-1.5 text-sm ${
                mode === "session"
                  ? "wq-btn-soft"
                  : "wq-btn-ghost border-0 bg-transparent"
              }`}
              onClick={() => setMode("session")}
            >
              This session
            </button>
            <button
              type="button"
              className={`wq-btn px-3 py-1.5 text-sm ${
                mode === "allTime"
                  ? "wq-btn-soft"
                  : "wq-btn-ghost border-0 bg-transparent"
              }`}
              onClick={() => setMode("allTime")}
            >
              All time
            </button>
          </div>
        </div>

        {isEmpty ? (
          <EmptyState />
        ) : (
          <RankedTable rows={rows} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-wq-border px-4 py-3">
          <p className="flex items-center gap-1.5 text-xs text-wq-ink-mute">
            <TrophyIcon className="h-3.5 w-3.5" />
            Sorted by{" "}
            <span className="font-semibold text-wq-ink-soft">Win rate</span>
            <ArrowRightIcon className="h-3 w-3" />
            <span className="font-semibold text-wq-ink-soft">Wins</span>
            <ArrowRightIcon className="h-3 w-3" />
            <span className="font-semibold text-wq-ink-soft">Games played</span>
          </p>
          <Link
            href="/wrenque/leaderboard"
            className="wq-btn wq-btn-ghost text-sm font-semibold"
            aria-label="Open the session leaderboard"
          >
            <span className="inline-flex items-center gap-1.5">
              <CrownIcon className="h-4 w-4 text-wq-gold" />
              View session leaderboard
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}