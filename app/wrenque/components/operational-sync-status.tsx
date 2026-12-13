"use client";

import { useSyncExternalStore } from "react";
import {
  discardPendingOperationalIntent,
  getOperationalSyncStatus,
  getPendingOperationalIntent,
  retryPendingOperationalSave,
  subscribe,
} from "@/app/wrenque/lib/store";

function downloadIntent() {
  const value = getPendingOperationalIntent();
  if (!value || typeof window === "undefined") return;
  const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "wrenque-unsaved-operational-intent.json";
  link.click();
  URL.revokeObjectURL(url);
}

export function OperationalSyncStatus() {
  const status = useSyncExternalStore(subscribe, getOperationalSyncStatus, getOperationalSyncStatus);
  if (status.mode !== "server") return null;
  const blocked = ["offline", "conflict", "unauthorized", "error", "review"].includes(status.state);
  return <>
    <div className="mx-auto flex max-w-[1180px] items-center justify-end gap-2 px-5 pb-2 text-xs text-wq-ink-soft sm:px-6 lg:px-10" aria-live="polite">
      <span>Control: Active</span><span>·</span>
      <span>{status.state === "saved" ? "Sync: Saved" : status.state === "saving" ? "Sync: Saving" : `Sync: ${status.state}`}</span>
    </div>
    {blocked ? <div role="alertdialog" aria-modal="true" aria-labelledby="operational-sync-title" className="fixed inset-0 z-[9998] grid place-items-center bg-[#10162b]/80 p-5">
      <section className="w-full max-w-lg rounded-2xl bg-white p-6 text-wq-ink shadow-2xl">
        <h2 id="operational-sync-title" className="text-lg font-bold">Changes are not saved</h2>
        <p className="mt-2 text-sm text-wq-ink-soft">{status.message ?? "The last operational change was not committed."}</p>
        <p className="mt-2 text-xs text-wq-ink-soft">The displayed session remains the last server-committed state. Unsaved changes will not be replayed after reload.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button className="wq-btn wq-btn-ghost" type="button" onClick={downloadIntent}>Download unsaved data</button>
          {status.state === "offline" || status.state === "error" ? <button className="wq-btn wq-btn-primary" type="button" onClick={retryPendingOperationalSave}>Retry save</button> : null}
          {status.state === "review" || status.state === "conflict" || status.state === "unauthorized" ? <button className="wq-btn wq-btn-primary" type="button" onClick={() => { if (window.confirm("After downloading anything you need to keep, discard this unsaved intent and reload the latest server state?")) { discardPendingOperationalIntent(); window.location.reload(); } }}>Discard intent and reload</button> : null}
          <button className="wq-btn wq-btn-ghost" type="button" onClick={() => { if (window.confirm("Discard the uncommitted changes? The saved server session will remain unchanged.")) discardPendingOperationalIntent(); }}>Discard unsaved changes</button>
        </div>
      </section>
    </div> : null}
  </>;
}
