"use client";

import { useEffect, useState } from "react";

export function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/* The match clock is derived from startedAt (the single source of truth) and
   merely re-aggregated on a 1s tick. No accumulated interval value is stored,
   so timers are accurate after a refresh and stop as soon as the match is
   completed/cancelled (the component unmounts with the live match). */
export function MatchTimer({
  startedAt,
  className,
}: {
  startedAt: string;
  className?: string;
}) {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <time className={className} dateTime={startedAt}>
      {formatElapsed(now - Date.parse(startedAt))}
    </time>
  );
}