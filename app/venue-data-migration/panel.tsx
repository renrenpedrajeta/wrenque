"use client";

import { useState, useActionState } from "react";
import { migrateLocalStorageAction, type MigrationActionState } from "@/app/venue-data-migration/actions";

const INITIAL_STATE: MigrationActionState = {};

export default function MigrationPanel({ venueId, existingServerData, existingPlayerCount, existingSessionCount }: {
  venueId: string; existingServerData: boolean; existingPlayerCount: number; existingSessionCount: number;
}) {
  const [state, action, pending] = useActionState(migrateLocalStorageAction, INITIAL_STATE);
  const [scopedSnapshot, setScopedSnapshot] = useState("");
  const [legacySnapshot, setLegacySnapshot] = useState("");
  const [sourceMode, setSourceMode] = useState<"scoped" | "legacy" | "">("");
  const [scopedAvailable, setScopedAvailable] = useState(false);
  const [legacyAvailable, setLegacyAvailable] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [backupDone, setBackupDone] = useState(false);
  const [localSummary, setLocalSummary] = useState("");

  function exportBackup() {
    try {
      const prefix = `wq.venue.${venueId}.`;
      const scoped = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("wq-storage-scope="))?.slice("wq-storage-scope=".length);
      if (decodeURIComponent(scoped ?? "") !== venueId) throw new Error("The browser storage scope does not match the selected venue.");
      const playersRaw = localStorage.getItem(`${prefix}players`);
      const sessionsRaw = localStorage.getItem(`${prefix}sessions`);
      const activeRaw = localStorage.getItem(`${prefix}activeSessionId`);
      const legacyPlayersRaw = localStorage.getItem("wq.players");
      const legacySessionsRaw = localStorage.getItem("wq.sessions");
      const legacyActiveRaw = localStorage.getItem("wq.activeSessionId");
      const rawBackup = { format: "wrenque-localstorage-backup-v1", venueId, exportedAt: new Date().toISOString(), scopedLocalStorage: { players: playersRaw, sessions: sessionsRaw, activeSessionId: activeRaw }, legacyUnscopedLocalStorage: { players: legacyPlayersRaw, sessions: legacySessionsRaw, activeSessionId: legacyActiveRaw } };
      const blob = new Blob([JSON.stringify(rawBackup, null, 2)], { type: "application/json" });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = objectUrl; link.download = `wrenque-${venueId}-backup.json`; link.click(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      const players = playersRaw ? JSON.parse(playersRaw) : [];
      const sessions = sessionsRaw ? JSON.parse(sessionsRaw) : [];
      const activeSessionId = activeRaw || null;
      const source = { players, sessions, activeSessionId };
      const legacySource = { players: legacyPlayersRaw ? JSON.parse(legacyPlayersRaw) : [], sessions: legacySessionsRaw ? JSON.parse(legacySessionsRaw) : [], activeSessionId: legacyActiveRaw || null };
      setScopedSnapshot(JSON.stringify(source)); setLegacySnapshot(JSON.stringify(legacySource));
      const scopedHasData = players.length > 0 || sessions.length > 0;
      const legacyHasData = legacySource.players.length > 0 || legacySource.sessions.length > 0;
      setScopedAvailable(scopedHasData); setLegacyAvailable(legacyHasData);
      setSourceMode(scopedHasData ? "scoped" : ""); setIdempotencyKey(crypto.randomUUID()); setBackupDone(true);
      setLocalSummary(`Backup exported: ${players.length} selected-venue players, ${sessions.length} selected-venue sessions; ${legacySource.players.length} unscoped legacy players, ${legacySource.sessions.length} unscoped legacy sessions.`);
    } catch (error) {
      setBackupDone(false); setLocalSummary(error instanceof Error ? error.message : "Browser data could not be exported.");
    }
  }

  return <div className="wq-admin-form" style={{ display: "block" }}>
    <h2>Step 1 — Export a local backup</h2>
    <p>Downloads the original scoped localStorage strings and a readable snapshot. This does not delete or modify browser records.</p>
    <button type="button" onClick={exportBackup}>Download local backup</button>
    {localSummary && <p role="status">{localSummary}</p>}
    {backupDone && <form action={action} className="wq-auth-form">
      <input type="hidden" name="venueId" value={venueId}/>
      <input type="hidden" name="snapshot" value={sourceMode === "legacy" ? legacySnapshot : scopedSnapshot}/>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey}/>
      <h2>Step 2 — Review and import</h2>
      <fieldset><legend>Choose the source data for this venue</legend>
        <label><input type="radio" name="sourceMode" value="scoped" checked={sourceMode === "scoped"} onChange={() => { setSourceMode("scoped"); setIdempotencyKey(crypto.randomUUID()); }} disabled={!scopedAvailable}/> Selected venue&apos;s scoped data</label>
        {!scopedAvailable && <p>No selected-venue local records were found.</p>}
        {legacyAvailable && <label><input type="radio" name="sourceMode" value="legacy" checked={sourceMode === "legacy"} onChange={() => { setSourceMode("legacy"); setIdempotencyKey(crypto.randomUUID()); }}/> Unscoped data from before account/venue scoping (requires confirmation)</label>}
      </fieldset>
      {sourceMode === "legacy" && <label><input type="checkbox" name="confirmLegacy" required/> I confirm the unscoped legacy data belongs to this selected venue.</label>}
      <label><input type="checkbox" name="backupConfirmed" required/> I downloaded and can access the local backup file.</label>
      {existingServerData && <label><input type="checkbox" name="confirmExisting" required/> I reviewed the existing server data ({existingPlayerCount} players, {existingSessionCount} sessions) and authorize a conflict-checked merge.</label>}
      <p>Import requires stable UUIDs and an unambiguous active-session pointer. Conflicts stop the import. Newer server changes invalidate this review.</p>
      <button type="submit" disabled={pending || !sourceMode}>{pending ? "Reviewing and importing…" : "Confirm safe migration"}</button>
    </form>}
    {state.error && <p role="alert" className="wq-admin-error">{state.error}</p>}
    {state.issues?.map((issue) => <p key={issue} role="alert">• {issue}</p>)}
    {state.success && <p role="status" className="wq-admin-success">{state.success}</p>}
    {existingServerData && <p>Current server state stays intact if a record conflicts or validation fails ({existingPlayerCount} players, {existingSessionCount} sessions).</p>}
  </div>;
}
