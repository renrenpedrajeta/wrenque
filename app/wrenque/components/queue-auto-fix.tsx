"use client";

import { useState, useSyncExternalStore } from "react";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import { getOperationalSyncStatus, subscribe } from "@/app/wrenque/lib/store";
import { hasIncompleteStandardQueueGame } from "@/app/wrenque/lib/queue-repair";

export default function QueueAutoFix() {
  const { state, getActiveSession, previewAutoFixQueue, applyAutoFixQueue } = useWrenQue();
  const sync = useSyncExternalStore(subscribe, getOperationalSyncStatus, getOperationalSyncStatus);
  const session = getActiveSession(state);
  const hasIncompleteGame = hasIncompleteStandardQueueGame(session);
  const [error, setError] = useState("");
  const unavailable = sync.state === "saving"
    || sync.state === "offline"
    || sync.state === "conflict"
    || sync.state === "unauthorized"
    || sync.state === "error"
    || sync.state === "review";
  const disabled = !session || !hasIncompleteGame || unavailable;

  function applyRepair() {
    if (disabled) return;
    setError("");
    const plan = previewAutoFixQueue();
    if (!plan?.hasChanges) return;
    const result = applyAutoFixQueue(plan.token);
    if (!result.ok) setError(result.error);
  }

  return (
    <>
      <button
        type="button"
        className="wq-btn wq-btn-soft"
        aria-label="Auto Fix incomplete scheduled games"
        aria-busy={sync.state === "saving"}
        disabled={disabled}
        onClick={applyRepair}
        title={disabled && unavailable ? sync.message : undefined}
      >
        AUTO FIX
      </button>
      {error ? <p role="alert" className="basis-full text-right text-xs text-[#b4232a]">{error}</p> : null}
    </>
  );
}
