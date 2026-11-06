"use client";

import { CalendarIcon, PlusIcon, PowerIcon } from "@/app/wrenque/components/icons";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { formatSessionDay } from "@/app/wrenque/lib/format";

export default function SessionManager({
  onEndSession,
  onNewSession,
}: {
  onEndSession: () => void;
  onNewSession: () => void;
}) {
  const { state, getActiveSession } = useWrenQue();
  const session = getActiveSession(state);
  if (!session) return null;

  return (
    <section
      aria-labelledby="session-manager-title"
      className="wq-card flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-5"
    >
      <div className="min-w-0">
        <p className="wq-eyebrow" id="session-manager-title">
          Current session
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h2 className="truncate text-lg font-bold tracking-tight text-wq-ink">
            {session.name}
          </h2>
          <span className="wq-badge wq-badge-live">
            <span className="wq-live-dot" />
            Active
          </span>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-wq-ink-soft">
          <CalendarIcon className="h-4 w-4" />
          {formatSessionDay(session.createdAt)} · {session.format} ·{" "}
          {session.courtCount} {session.courtCount === 1 ? "court" : "courts"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="wq-btn wq-btn-ghost"
          onClick={onEndSession}
        >
          <PowerIcon className="h-4 w-4" />
          End session
        </button>
        <button
          type="button"
          className="wq-btn wq-btn-soft"
          disabled
          title="There is already an active session"
          onClick={onNewSession}
        >
          <PlusIcon className="h-4 w-4" />
          New session
        </button>
      </div>

      <p
        role="note"
        className="w-full border-t border-wq-border pt-3 text-xs font-medium uppercase tracking-wide text-wq-ink-mute"
      >
        End the current session first — there is already an active session.
      </p>
    </section>
  );
}