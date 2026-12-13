import { validPlay } from "./tournament-play";
import { validSchedule } from "./round-robin";
export type MigrationSnapshot = {
  players: Array<{ id: string; name: string; [key: string]: unknown }>;
  sessions: Array<{ id: string; status: "active" | "ended"; [key: string]: unknown }>;
  activeSessionId: string | null;
  [key: string]: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type MigrationAnalysis = { ok: true; snapshot: MigrationSnapshot } | { ok: false; issues: string[] };

export function analyzeMigrationSnapshot(value: unknown): MigrationAnalysis {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, issues: ["Snapshot must be an object."] };
  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.players) || !Array.isArray(data.sessions) || !(data.activeSessionId === null || typeof data.activeSessionId === "string")) {
    return { ok: false, issues: ["Snapshot must include player/session arrays and an activeSessionId."] };
  }
  const issues: string[] = [];
  const playerIds = new Map<string, string>();
  const playerNames = new Set<string>();
  for (const item of data.players) {
    if (!item || typeof item !== "object" || Array.isArray(item)) { issues.push("A player record is malformed."); continue; }
    const p = item as Record<string, unknown>;
    if (typeof p.id !== "string" || !UUID.test(p.id) || typeof p.name !== "string" || !p.name.trim()) { issues.push("A player is missing a stable UUID or name."); continue; }
    const serialized = stableJson(p);
    if (playerIds.has(p.id) && playerIds.get(p.id) !== serialized) issues.push(`Player ID ${p.id} has conflicting records.`);
    playerIds.set(p.id, serialized);
    const name = p.name.trim().toLocaleLowerCase();
    if (playerNames.has(name)) issues.push(`Player name “${p.name.trim()}” is duplicated or ambiguous.`);
    playerNames.add(name);
  }
  const sessionIds = new Map<string, string>();
  const activeIds: string[] = [];
  for (const item of data.sessions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) { issues.push("A session record is malformed."); continue; }
    const s = item as Record<string, unknown>;
    if (typeof s.id !== "string" || !UUID.test(s.id) || (s.status !== "active" && s.status !== "ended") || !Array.isArray(s.playerIds) || !Array.isArray(s.waitingQueue)) { issues.push("A session is missing stable identifiers or required queue fields."); continue; }
    if (s.tournament !== undefined && s.tournament !== null) {
      const tournament = s.tournament as Record<string, unknown>;
      if (!tournament || typeof tournament !== "object" || Array.isArray(tournament) || (tournament.lifecycle !== "registration" && tournament.lifecycle !== "round-robin")) {
        issues.push(`Session ${s.id} has an invalid Tournament lifecycle.`);
      } else if (tournament.schemaVersion === 1 && tournament.lifecycle === "registration") {
        /* Prompt 02A sessions stored only this lifecycle marker. Keep them
           readable so the application can upgrade them without losing data. */
      } else if (tournament.schemaVersion !== 2 || !Array.isArray(tournament.teams) || !Number.isSafeInteger(tournament.nextTeamNumber) || Number(tournament.nextTeamNumber) < 1) {
        issues.push(`Session ${s.id} has an unsupported or incomplete Tournament record.`);
      } else {
        const teamIds = new Set<string>();
        const teamNumbers = new Set<number>();
        const assignedPlayers = new Set<string>();
        let largestTeamNumber = 0;
        for (const teamValue of tournament.teams) {
          if (!teamValue || typeof teamValue !== "object" || Array.isArray(teamValue)) {
            issues.push(`Session ${s.id} contains a malformed Tournament team.`);
            continue;
          }
          const team = teamValue as Record<string, unknown>;
          const teamPlayerIds = team.playerIds;
          if (typeof team.id !== "string" || !UUID.test(team.id) ||
              !Number.isSafeInteger(team.teamNumber) || Number(team.teamNumber) < 1 ||
              !Array.isArray(teamPlayerIds) || teamPlayerIds.length !== 2 ||
              teamPlayerIds.some((playerId) => typeof playerId !== "string" || !UUID.test(playerId)) ||
              teamPlayerIds[0] === teamPlayerIds[1] ||
              (team.name !== undefined && (typeof team.name !== "string" || team.name.length > 60))) {
            issues.push(`Session ${s.id} contains an invalid Tournament team.`);
            continue;
          }
          const teamNumber = Number(team.teamNumber);
          if (teamIds.has(team.id) || teamNumbers.has(teamNumber)) issues.push(`Session ${s.id} contains duplicate Tournament team identities.`);
          teamIds.add(team.id);
          teamNumbers.add(teamNumber);
          largestTeamNumber = Math.max(largestTeamNumber, teamNumber);
          for (const playerId of teamPlayerIds as string[]) {
            if (!playerIds.has(playerId)) issues.push(`Tournament team ${team.id} references a player outside this venue snapshot.`);
            if (assignedPlayers.has(playerId)) issues.push(`Tournament player ${playerId} is assigned to more than one team.`);
            assignedPlayers.add(playerId);
          }
        }
        if (tournament.lifecycle === "round-robin" && !validSchedule(tournament.schedule, [...teamIds])) issues.push("Invalid official Round Robin schedule.");
        if (tournament.play !== undefined && (tournament.lifecycle !== "round-robin" || !validSchedule(tournament.schedule,[...teamIds]) || !validPlay(tournament.schedule,tournament.play,Number(s.courtCount)))) issues.push("Invalid tournament execution records.");
        if (Number(tournament.nextTeamNumber) <= largestTeamNumber) issues.push(`Session ${s.id} has a Tournament team counter that could reuse a number.`);
      }
    }
    const serialized = stableJson(s);
    if (sessionIds.has(s.id) && sessionIds.get(s.id) !== serialized) issues.push(`Session ID ${s.id} has conflicting records.`);
    sessionIds.set(s.id, serialized);
    if (s.status === "active") activeIds.push(s.id);
  }
  if (activeIds.length > 1) issues.push("The snapshot contains more than one active session.");
  const expectedActiveId = activeIds[0] ?? null;
  if (data.activeSessionId !== expectedActiveId) issues.push("The active-session pointer does not match session status.");
  if (issues.length) return { ok: false, issues: [...new Set(issues)] };
  return { ok: true, snapshot: data as MigrationSnapshot };
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, stableValue(entry)]));
  }
  return value;
}

function stableJson(value: unknown): string { return JSON.stringify(stableValue(value)); }

export function mergeMigrationSnapshots(server: MigrationSnapshot | null, local: MigrationSnapshot): MigrationAnalysis {
  const localCheck = analyzeMigrationSnapshot(local);
  if (!localCheck.ok) return localCheck;
  if (!server) return { ok: true, snapshot: structuredClone(local) };
  const serverCheck = analyzeMigrationSnapshot(server);
  if (!serverCheck.ok) return { ok: false, issues: ["Existing server snapshot is ambiguous.", ...serverCheck.issues] };
  const issues: string[] = [];
  const mergeRecords = <T extends { id: string }>(existing: T[], incoming: T[], label: string): T[] => {
    const result = [...existing];
    const byId = new Map(existing.map((item) => [item.id, item]));
    for (const item of incoming) {
      const prior = byId.get(item.id);
      if (!prior) { result.push(item); byId.set(item.id, item); }
      else if (stableJson(prior) !== stableJson(item)) issues.push(`${label} ID ${item.id} has different server and local records.`);
    }
    return result;
  };
  const players = mergeRecords(server.players, local.players, "Player");
  const sessions = mergeRecords(server.sessions, local.sessions, "Session");
  const names = new Map<string, string>();
  for (const player of players) {
    const name = player.name.trim().toLocaleLowerCase();
    const otherId = names.get(name);
    if (otherId && otherId !== player.id) issues.push(`Player name “${player.name.trim()}” belongs to different IDs in the two datasets.`);
    names.set(name, player.id);
  }
  const activeIds = sessions.filter((session) => session.status === "active").map((session) => session.id);
  if (activeIds.length > 1) issues.push("Both datasets contain different active sessions; choose which session to keep before importing.");
  if (issues.length) return { ok: false, issues: [...new Set(issues)] };
  const snapshot = { ...server, ...local, players, sessions, activeSessionId: activeIds[0] ?? null };
  return { ok: true, snapshot };
}
