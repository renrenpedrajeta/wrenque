"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import {
  disableServerOperationalPersistence,
  enableServerOperationalPersistence,
  failServerOperationalInitialization,
  getOperationalSyncStatus,
  subscribe,
  type AppState,
} from "@/app/wrenque/lib/store";
import { persistVenueOperationalState } from "@/app/wrenque/operational-actions";

export function OperationalPersistenceProvider({
  actorId, venueId, venueName, snapshot, version, controllerGeneration, children,
}: {
  actorId: string;
  venueId: string;
  venueName: string;
  snapshot: AppState | null;
  version: number;
  controllerGeneration: number;
  children: ReactNode;
}) {
  const status = useSyncExternalStore(subscribe, getOperationalSyncStatus, getOperationalSyncStatus);
  useEffect(() => {
    try {
      enableServerOperationalPersistence({
        actorId, venueId, venueName, snapshot, version, controllerGeneration,
        write: (currentSnapshot, expectedVersion, idempotencyKey, operationType, generation) =>
          persistVenueOperationalState(venueId, currentSnapshot, expectedVersion, idempotencyKey, operationType, generation),
      });
    } catch (error) {
      failServerOperationalInitialization(venueId, venueName,
        error instanceof Error ? error.message : "The authoritative venue state could not be loaded safely.");
    }
    return () => disableServerOperationalPersistence();
  }, [actorId, venueId, venueName, snapshot, version, controllerGeneration]);

  if (status.mode !== "server" || status.venueId !== venueId) return <div role="status" className="p-8 text-center text-wq-ink-soft">Loading saved venue session…</div>;
  if (!serverStoreReady(status.state) && !(status.state === "error" && status.pendingCount > 0)) return <main role="alert" className="mx-auto max-w-xl p-8 text-center text-wq-ink">
    <h1 className="text-xl font-bold">Venue session could not be loaded safely</h1>
    <p className="mt-3 text-sm text-wq-ink-soft">{status.message}</p>
    <a className="wq-btn wq-btn-primary mt-5 inline-flex" href="/venues">Return to venue selection</a>
  </main>;
  return <>{children}</>;
}

function serverStoreReady(state: string) {
  return ["saved", "saving", "offline", "conflict", "unauthorized", "review"].includes(state);
}
