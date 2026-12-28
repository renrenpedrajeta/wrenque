"use client";

import { useEffect, useState } from "react";
import { CalendarIcon, ClockIcon, PlayCircleIcon, UsersIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - since) / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

export default function SessionStatus() {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);
  if (!session) return null;
  const started = new Date(session.createdAt);
  const knownStart = Number.isFinite(started.getTime());
  const rows = [
    { label: "Session", icon: PlayCircleIcon, value: <span className="wq-badge wq-badge-soft">In progress</span> },
    { label: "Started", icon: CalendarIcon, value: knownStart ? <time dateTime={session.createdAt}>{started.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time> : "—" },
    { label: "Elapsed", icon: ClockIcon, value: knownStart ? <Elapsed since={started.getTime()} /> : "—" },
    { label: "Format", icon: UsersIcon, value: `Open play · ${session.format}` },
  ];
  return (
    <section aria-labelledby="session-status-title">
      <h2 id="session-status-title" className="wq-title board-heading">Session status</h2>
      <dl className="board-panel session-facts">
        {rows.map(({ label, icon: Icon, value }) => (
          <div key={label}><dt><Icon className="size-4 shrink-0" />{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}
