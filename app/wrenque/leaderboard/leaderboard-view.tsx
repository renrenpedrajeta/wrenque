"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import {
  ArrowLeftIcon,
  DownloadIcon,
  TrophyIcon,
  WrenMarkIcon,
} from "@/app/wrenque/components/icons";
import ThemePicker from "@/app/wrenque/components/theme-picker";
import ThemedLeaderboard from "@/app/wrenque/components/themed-leaderboard";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import {
  exportLeaderboardPng,
  formatSessionDate,
} from "@/app/wrenque/lib/leaderboard-export";
import {
  DEFAULT_LEADERBOARD_THEME_ID,
  getLeaderboardTheme,
  type LeaderboardThemeId,
} from "@/app/wrenque/lib/leaderboard-themes";
import { getSessionLeaderboard } from "@/app/wrenque/lib/rankings";
import type { Session } from "@/app/wrenque/lib/store";

function EmptyBoard({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#eceef5] text-wq-ink-mute">
        <TrophyIcon className="h-6 w-6" />
      </span>
      <h2 className="text-lg font-bold text-wq-ink">{label}</h2>
      <p className="max-w-[24rem] text-sm leading-relaxed text-wq-ink-soft">
        {label.startsWith("No sessions")
          ? "Start an open play session and finish a few games — results build the leaderboard automatically."
          : "Finish a game to build the rankings for this session."}
      </p>
    </div>
  );
}

export default function LeaderboardView({
  sessionId,
}: {
  sessionId: string | null;
}) {
  const router = useRouter();
  const { state } = useWrenQue();

  const [themeId, setThemeId] = useState<LeaderboardThemeId>(
    DEFAULT_LEADERBOARD_THEME_ID,
  );
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const theme = useMemo(() => getLeaderboardTheme(themeId), [themeId]);

  const targetSession = useMemo((): Session | null => {
    if (sessionId) {
      return state.sessions.find((session) => session.id === sessionId) ?? null;
    }
    const active = state.sessions.find(
      (session) =>
        session.id === state.activeSessionId && session.status === "active",
    );
    if (active) return active;
    const latest = state.sessions[state.sessions.length - 1];
    return latest ? latest : null;
  }, [sessionId, state.sessions, state.activeSessionId]);

  const rows = useMemo(
    () => (targetSession ? getSessionLeaderboard(state, targetSession.id) : []),
    [state, targetSession],
  );

  const completedCount = useMemo(
    () =>
      targetSession
        ? targetSession.matches.filter(
            (match) =>
              match.status === "completed" &&
              (match.winner === "A" || match.winner === "B"),
          ).length
        : 0,
    [targetSession],
  );

  const handleDownload = useCallback(async () => {
    if (!targetSession) return;
    setExporting(true);
    setExportError(null);
    try {
      await exportLeaderboardPng({
        sessionName: targetSession.name,
        format: targetSession.format,
        dateLabel: formatSessionDate(targetSession.createdAt),
        rows,
        completedCount,
        theme,
      });
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "Could not export the screenshot.",
      );
    } finally {
      setExporting(false);
    }
  }, [targetSession, rows, completedCount, theme]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-8 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/wrenque"
          className="wq-btn wq-btn-ghost text-sm"
          aria-label="Back to the WrenQue dashboard"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Dashboard
        </Link>

        {state.sessions.length > 1 ? (
          <label className="flex items-center gap-2 text-xs text-wq-ink-mute">
            <span className="font-wq-mono uppercase tracking-[0.12em]">
              Session
            </span>
            <select
              className="wq-select w-auto py-1.5 text-sm"
              aria-label="Choose the session to display"
              value={targetSession?.id ?? ""}
              onChange={(event) => {
                const id = event.target.value;
                router.replace(
                  id ? `/wrenque/leaderboard?session=${id}` : "/wrenque/leaderboard",
                );
              }}
            >
              {state.sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="flex flex-col items-center pb-6 pt-10 text-center">
        <div className="flex items-center gap-2 text-wq-ink">
          <WrenMarkIcon className="h-4 w-4" />
          <span className="text-sm font-bold tracking-[0.22em] text-wq-ink">
            WRENQUE
          </span>
        </div>

        {targetSession ? (
          <div className="mt-8 w-full">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <ThemePicker value={themeId} onChange={setThemeId} />
              <button
                type="button"
                className="wq-btn wq-btn-primary"
                onClick={handleDownload}
                disabled={exporting}
              >
                <DownloadIcon className="h-4 w-4" />
                {exporting ? "Preparing…" : "Download screenshot"}
              </button>
            </div>

            {exportError ? (
              <p
                role="alert"
                className="mb-3 rounded-lg bg-[#fbeaea] px-3 py-2 text-left text-sm text-[#b4232a]"
              >
                {exportError}
              </p>
            ) : null}

            <div className="mx-auto w-full max-w-2xl">
              <ThemedLeaderboard
                theme={theme}
                session={targetSession}
                rows={rows}
                completedCount={completedCount}
              />
            </div>
          </div>
        ) : (
          <div className="mt-10 w-full max-w-xl rounded-[1.75rem] border border-wq-border bg-white p-8 shadow-[0_24px_60px_rgb(21_27_54/0.12)]">
            <EmptyBoard label="No sessions yet." />
          </div>
        )}
      </div>
    </div>
  );
}
