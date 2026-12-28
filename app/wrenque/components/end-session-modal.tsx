"use client";
import { getSnapshot } from "../lib/store";
import { manageCourt, ownerKey } from "../lib/local-pairing-client";

import { useState } from "react";

import { PowerIcon } from "@/app/wrenque/components/icons";
import Modal from "@/app/wrenque/components/modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { formatSessionDay } from "@/app/wrenque/lib/format";

export default function EndSessionModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const { state, getActiveSession, getLiveMatches, endActiveSession } = useWrenQue();
  const [error, setError] = useState<string | null>(null);
  const session = getActiveSession(state);
  if (!session) return null;

  async function handleEnd() {
    if (session && !session.tournament && !getLiveMatches(session).length && !session.queuedGames.length && localStorage.getItem(ownerKey(session.id))) {
      try { await manageCourt(session, "close"); }
      catch { setError("Could not disconnect umpires. Please retry."); return; }
    }
    if (getActiveSession(getSnapshot())?.id !== session?.id) return;
    const result = endActiveSession();
    if (result.ok) {
      onClose();
    } else {
      setError(result.error);
    }
  }

  return (
    <Modal title="End this session" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl border border-wq-border bg-wq-surface-soft px-4 py-3">
          <p className="text-sm font-semibold text-wq-ink">{session.name}</p>
          <p className="mt-0.5 text-xs text-wq-ink-soft">
            {formatSessionDay(session.createdAt)} · {session.format}
          </p>
        </div>

        <p className="text-sm leading-relaxed text-wq-ink-soft">
          Completed matches and history will be preserved. The session will no
          longer be active — start a new one whenever you like.
        </p>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-wq-border bg-wq-surface-soft px-3 py-2 text-sm font-medium text-wq-ink"
          >
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
          <button
            type="button"
            className="wq-btn wq-btn-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wq-btn wq-btn-primary"
            onClick={handleEnd}
          >
            <PowerIcon className="h-4 w-4" />
            End session
          </button>
        </div>
      </div>
    </Modal>
  );
}