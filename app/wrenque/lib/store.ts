"use client";
import { cancelReasons, validPlay, validRules, validFinal, progress, defaultRules, type Rules, type TournamentPlay, type Execution } from "./tournament-play";
import { roundRobinMatchId, circleSchedule, validSchedule, type Schedule } from "./round-robin";


/* ==========================================================================
   WRENQUE — local store.

   A tiny external store (no dependency) backed by localStorage. The current
   state is cached in memory and hydrated once from localStorage on first
   access; every action commits a new state, persists it, and notifies
   subscribers. `useWrenQue` in hooks/use-wrenque.ts connects this to React.

   Three storage keys mirror the suggested shape (players, sessions,
   activeSessionId) with a `wq.` prefix. Malformed JSON or wrong shapes fall
   back to empty/default state instead of throwing.
   ========================================================================== */

import { isKingQueenAvailable } from "@/app/wrenque/lib/feature-availability";
import { cancelVoiceAnnouncement, normalizeVoiceAnnouncerVoice, type VoiceAnnouncerVoice } from "@/app/wrenque/lib/voice-announcer";
import { analyzeMigrationSnapshot } from "@/app/wrenque/lib/operational-migration";
import { storageKeyForVenue } from "@/app/wrenque/lib/venue-storage-scope";
import { buildAutoFixPlan, createIncompleteGame } from "@/app/wrenque/lib/queue-repair";

export type LegacySkillLevel = 1 | 2 | 3 | 4 | 5;
export type SkillLevel =
  | LegacySkillLevel
  | "beginner"
  | "novice"
  | "high-novice"
  | "lower-intermediate"
  | "advanced-intermediate"
  | "advanced";

export const SKILL_LEVELS: SkillLevel[] = [
  "beginner",
  "novice",
  "high-novice",
  "lower-intermediate",
  "advanced-intermediate",
  "advanced",
];

export type Player = {
  id: string;
  name: string;
  skillLevel: SkillLevel;
  createdAt: string;
};

export type SessionFormat = "Doubles";

export type Match = {
  id: string;
  sessionId: string;
  courtId: string;
  /* Exactly two player IDs per team. Players in a live match are "playing"
     and therefore excluded from the waiting queue. */
  teamA: string[];
  teamB: string[];
  status: "live" | "completed" | "voided";
  /* Source of truth for the match clock; timers derive elapsed time from it. */
  startedAt: string;
  completedAt?: string;
  winner?: "A" | "B";
  finalScore?: [number,number];
  /* Ranked/unranked status for this match. Defaults to true (ranked). */
  ranked?: boolean;
  kingQueenAssignmentId?: string;
  kingQueenTeamAId?: string;
  kingQueenTeamBId?: string;
  kingQueenTeamANames?: string;
  kingQueenTeamBNames?: string;
  /* Legacy pause marker retained when loading older session data. */
  kingQueenReturnToMainOnCompletion?: boolean;
};

export type KingQueenTeam = {
  id: string;
  name: string;
  playerIds: [string, string];
  createdAt: string;
  archivedAt?: string;
};

export type LockInPartner = { id: string; player1Id: string; player2Id: string; locked: boolean };

export type TournamentTeam = {
  id: string;
  teamNumber: number;
  name: string;
  playerIds: [string, string];
  createdAt: string;
};

/** V1 activation stores registration state only. Tournament gameplay is added
 * in a later phase; absence of this record means Open Play is active. */
export type TournamentState =
  | { schemaVersion: 1 | 2; lifecycle: "registration"; teams: TournamentTeam[]; nextTeamNumber: number }
  | { schemaVersion: 2; lifecycle: "round-robin"; teams: TournamentTeam[]; nextTeamNumber: number; schedule: Schedule; play?: TournamentPlay };

type OfficialTournament = Extract<TournamentState, { lifecycle: "round-robin" }>;

export type TournamentArchive = {
  tournament: OfficialTournament;
  name: string;
  courtCount: number;
  canceledMatchIds: string[];
  termination: {
    tournamentId: string;
    from: "round-robin";
    lifecycle: "force-ended" | "completed";
    completed: number;
    live: number;
    remaining: number;
    at: number;
    actor: string;
    venue: string | null;
    generation: number | null;
  };
};

export type TournamentTeamPlayerInput =
  | { kind: "saved"; playerId: string }
  | { kind: "new"; name: string; skillLevel: SkillLevel };

export type TournamentTeamInput = {
  name?: string;
  player1: TournamentTeamPlayerInput;
  player2: TournamentTeamPlayerInput;
};

export type TournamentTeamMutationResult =
  | { ok: true; team: TournamentTeam }
  | { ok: false; error: string };

export type QueuedGameRepair = {
  status: "incomplete" | "unresolved";
  vacancies: Array<{ team: "A" | "B"; index: 0 | 1 }>;
  removedPlayerIds: string[];
  /* Carry Auto Fix's same-run exclusion across a still-incomplete cascade so
     the next click cannot immediately put an explicitly removed player back. */
  autoFixExcludedPlayerIds?: string[];
  reason?: string;
};

export type KingQueenCourtRotation = {
  courtId: string;
  holderTeamId?: string;
  waitingTeamIds: string[];
};

export type LegacyKingQueenSnapshot = {
  migratedAt: string;
  waitingPlayerIds: string[];
  queuedGames: QueuedGame[];
  assignments: KingQueenAssignment[];
};

export type CourtInfo = {
  id: string;
  name: string;
  number: number;
  match?: Match;
};

export type QueuedGame = {
  id: string;
  sessionId: string;
  /* Exactly two player IDs per team. Players in a queued game are reserved
     for that upcoming game: checked in but not in the waiting queue, and
     never counted as playing. */
  teamA: string[];
  teamB: string[];
  createdAt: string;
  /* Queue-entry priorities are captured when players are reserved so a later
     Auto Fix carryover can restore their original wait claim. */
  queuePriorityAt?: Record<string, string>;
  /* Present only while a standard scheduled assignment has open positions. */
  repair?: QueuedGameRepair;
  /* Ranked/unranked status for this queued game. Defaults to true (ranked). */
  ranked?: boolean;
  /* King & Queen reservations are court-pinned in the existing Game Queue. */
  courtId?: string;
  kingQueenAssignmentId?: string;
};

export type KingQueenAssignment = {
  id: string;
  status: "proposed" | "reserved" | "failed" | "playing" | "completed" | "canceled";
  /* Legacy proposals may still be backed by Main until confirmed. */
  queueSource?: "king-queen" | "main";
  selectedPlayerIds: string[];
  teamA: string[];
  teamB: string[];
  courtId: string;
  createdAt: string;
  queuedGameId?: string;
  matchId?: string;
  error?: string;
};

export type Session = {
  id: string;
  name: string;
  format: SessionFormat;
  courtCount: number;
  /* UI-only Pikol Score QR visibility for this session; connections are not
     implemented. Missing values from older saved sessions mean OFF. */
  pikolScoreIntegrationEnabled?: boolean;
  /* Manual browser speech announcements for live matches; missing legacy
     values are treated as Off. */
  voiceMatchAnnouncerEnabled?: boolean;
  /* Saved announcer selection; sessions without a saved value use Voice 1. */
  voiceMatchAnnouncerVoice?: VoiceAnnouncerVoice;
  /* Optional current-session performance compatibility for standard Auto Fill.
     Missing legacy values resolve to Off. */
  winnersVsLosersEnabled?: boolean;
  socialMixerEnabled?: boolean;
  /* Missing legacy values resolve to Off. Partnership records remain stored. */
  lockInPartnersEnabled?: boolean;
  lockInPartners?: LockInPartner[];
  /* Missing legacy value means Tournament Mode is Off. */
  tournament?: TournamentState;
  tournamentArchives?: TournamentArchive[];
  /* King & Queen matchmaking can be paused per session without clearing teams
     or rotations. */
  kingQueenEnabled?: boolean;
  playerIds: string[];
  /* Separate FIFO source for King & Queen matchmaking. */
  kingQueenWaitingQueue?: string[];
  /* Set after any explicit organizer queue action, including a removal. This
     prevents legacy proposal recovery from treating the remaining queue as an
     auto-generated snapshot and undoing the organizer's enrollment decision. */
  kingQueenQueueOrganizerManaged?: boolean;
  waitingQueue: string[];
  /* playerId → ISO timestamp for the player's current, uninterrupted wait. It
     is reconciled from `waitingQueue` on every commit, so it only ever holds a
     queue-entry time: dropped when a player leaves the queue, restarted when
     they rejoin. Persisted inside the session — never a separate store/mechanism
     — and purely presentational; no ranking or stats logic reads it. */
  queueEnteredAt?: Record<string, string>;
  createdAt: string;
  status: "active" | "ended";
  /* Live, completed and voided matches. Completed matches are the single
     source for games-played stats; voided matches are kept (not silently
     deleted) but never count toward stats. */
  matches: Match[];
  /* Planned upcoming games. Ordering of this array is the authoritative
     queue position; human-facing "GAME N" numbers are derived from it. */
  queuedGames: QueuedGame[];
  /* King & Queen workflow records live with their session so pending proposals
     and reservations survive refreshes without a second storage system. */
  kingQueenAssignments?: KingQueenAssignment[];
  /* Version 2: stable premade teams and one independent FIFO rotation per
     court. Legacy proposal records above remain archived for history. */
  kingQueenVersion?: 2;
  kingQueenTeams?: KingQueenTeam[];
  kingQueenRotations?: KingQueenCourtRotation[];
  legacyKingQueenSnapshot?: LegacyKingQueenSnapshot;
};

export type AppState = {
  players: Player[];
  sessions: Session[];
  activeSessionId: string | null;
};

function isKingQueenEnabled(session: Session | undefined): boolean {
  return isKingQueenAvailable() && session?.kingQueenEnabled !== false && !session?.tournament;
}

type NewSessionInput = {
  name: string;
  courtCount: number;
};

const KEY_PLAYERS = "wq.players";
const KEY_SESSIONS = "wq.sessions";
const KEY_ACTIVE = "wq.activeSessionId";
const KEY_PENDING_OPERATIONAL_INTENT = "wq.pendingOperationalIntent";
const KEY_ATOMIC_SNAPSHOT_JOURNAL = "wq.atomicSnapshotJournal";

const EMPTY_STATE: AppState = {
  players: [],
  sessions: [],
  activeSessionId: null,
};

const listeners = new Set<() => void>();
let cache: AppState | null = null;
let cacheScope: string | null = null;

export type OperationalSyncState = "local" | "saved" | "saving" | "offline" | "conflict" | "unauthorized" | "error" | "review";
export type OperationalSyncStatus = {
  mode: "local" | "server";
  state: OperationalSyncState;
  venueId?: string;
  venueName?: string;
  version: number;
  pendingCount: number;
  message?: string;
};

export type PendingOperationalIntent = {
  venueId: string;
  createdAt: string;
  expectedVersion: number;
  controllerGeneration: number;
  operations: Array<{ idempotencyKey: string; operationType: string; snapshot: AppState }>;
};

type ServerPersistenceWriter = (
  snapshot: AppState,
  expectedVersion: number,
  idempotencyKey: string,
  operationType: string,
  controllerGeneration: number,
) => Promise<
  | { ok: true; version: number }
  | { ok: false; state: Exclude<OperationalSyncState, "local" | "saved" | "saving" | "review">; message: string }
>;

type PendingServerCommit = { idempotencyKey: string; operationType: string; snapshot: AppState };
type ServerPersistenceContext = {
  venueId: string;
  venueName: string;
  controllerGeneration: number;
  version: number;
  actorId?: string;
  write: ServerPersistenceWriter;
};

const LOCAL_SYNC_STATUS: OperationalSyncStatus = { mode: "local", state: "local", version: 0, pendingCount: 0 };
let operationalSyncStatus: OperationalSyncStatus = LOCAL_SYNC_STATUS;
let serverPersistence: ServerPersistenceContext | null = null;
let serverCommittedState: AppState | null = null;
let pendingServerCommits: PendingServerCommit[] = [];
let recoveredPendingIntent = false;
let serverWriteBlocked = false;
let serverWriteInFlight = false;

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

function publishOperationalSyncStatus(status: OperationalSyncStatus): void {
  operationalSyncStatus = status;
  notifyListeners();
}

function storageScope(): string | null {
  if (serverPersistence) return serverPersistence.venueId.toLowerCase();
  if (typeof document === "undefined") return null;
  const value = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("wq-storage-scope="))?.slice("wq-storage-scope=".length);
  if (!value) return null;
  try {
    const decoded = decodeURIComponent(value);
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded) ? decoded.toLowerCase() : null;
  } catch { return null; }
}

function storageKey(key: string): string {
  return storageKeyForVenue(key, storageScope());
}

/* Cross-tab bridge. Another tab that commits writes the new state to
   localStorage and announces it; either signal reloads that state into this
   tab's cache and wakes subscribers, so a player-facing display follows the
   admin dashboard live without polling. Bound once per tab. */
const CHANNEL_NAME = "wq.state";
let crossTabBound = false;
let channel: BroadcastChannel | null = null;
let refreshQueued = false;

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createUuid(): string {
  if (typeof globalThis.crypto === "undefined") throw new Error("Secure random identifiers are unavailable.");
  if (typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function isSkillLevel(value: unknown): value is SkillLevel {
  return (
    typeof value === "string" &&
    SKILL_LEVELS.includes(value as SkillLevel)
  ) || (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampCourts(value: unknown, maximum: number): number {
  const numeric = typeof value === "number" ? Math.round(value) : 3;
  if (!Number.isFinite(numeric)) return 3;
  return Math.min(maximum, Math.max(1, numeric));
}

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(key));
  } catch {
    return null;
  }
}

function sanitizePlayers(value: unknown): Player[] {
  if (!Array.isArray(value)) return [];
  const players: Player[] = [];
  for (const raw of value) {
    if (!isObject(raw)) continue;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) continue;
    players.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
      name: name.slice(0, 60),
      skillLevel: isSkillLevel(raw.skillLevel) ? raw.skillLevel : 3,
      createdAt:
        typeof raw.createdAt === "string"
          ? raw.createdAt
          : new Date().toISOString(),
    });
  }
  return players;
}

function sanitizeMatch(value: unknown, sessionId: string): Match | null {
  if (!isObject(value)) return null;
  const idList = (candidate: unknown): string[] =>
    Array.isArray(candidate)
      ? candidate.filter((id): id is string => typeof id === "string")
      : [];
  /* Live matches store teamA/teamB. Prompt-2 era records stored one flat
     playerIds array, so fall back to that shape to stay forward compatible. */
  let teamA = idList(value.teamA);
  const teamB = idList(value.teamB);
  if (teamA.length === 0) teamA = idList(value.playerIds);
  if (teamA.length === 0 && teamB.length === 0) return null;
  const status: Match["status"] =
    value.status === "live"
      ? "live"
      : value.status === "voided"
        ? "voided"
        : "completed";
  const winner = value.winner === "A" || value.winner === "B" ? value.winner : undefined;
  return {
    id: typeof value.id === "string" && value.id ? value.id : createId(),
    sessionId: typeof value.sessionId === "string" ? value.sessionId : sessionId,
    courtId:
      typeof value.courtId === "string" && value.courtId
        ? value.courtId
        : `court-${Math.max(1, Number(value.courtIndex) + 1 || 1)}`,
    teamA,
    teamB,
    status,
    startedAt:
      typeof value.startedAt === "string"
        ? value.startedAt
        : new Date().toISOString(),
    completedAt:
      typeof value.completedAt === "string" ? value.completedAt : undefined,
    /* Voided/completed cancelled matches must not carry a winner. */
    winner: status === "live" ? undefined : winner,
    finalScore: status==="completed" && Array.isArray(value.finalScore) && value.finalScore.length===2 && value.finalScore.every(p=>Number.isSafeInteger(p)&&p>=0) ? [value.finalScore[0],value.finalScore[1]] : undefined,
    ranked: typeof value.ranked === "boolean" ? value.ranked : true,
    kingQueenAssignmentId:
      typeof value.kingQueenAssignmentId === "string"
        ? value.kingQueenAssignmentId
        : undefined,
    kingQueenTeamAId: typeof value.kingQueenTeamAId === "string" ? value.kingQueenTeamAId : undefined,
    kingQueenTeamBId: typeof value.kingQueenTeamBId === "string" ? value.kingQueenTeamBId : undefined,
    kingQueenTeamANames: typeof value.kingQueenTeamANames === "string" ? value.kingQueenTeamANames : undefined,
    kingQueenTeamBNames: typeof value.kingQueenTeamBNames === "string" ? value.kingQueenTeamBNames : undefined,
    kingQueenReturnToMainOnCompletion: value.kingQueenReturnToMainOnCompletion === true,
  };
}

function sanitizeQueuedGame(value: unknown, sessionId: string): QueuedGame | null {
  if (!isObject(value)) return null;
  if (value.repair !== undefined && value.repair !== null && !isObject(value.repair)) return null;
  const teamA = Array.isArray(value.teamA)
    ? value.teamA.filter((id): id is string => typeof id === "string" && !!id.trim())
    : [];
  const teamB = Array.isArray(value.teamB)
    ? value.teamB.filter((id): id is string => typeof id === "string" && !!id.trim())
    : [];
  const picked = [...teamA, ...teamB];
  const rawRepair = isObject(value.repair) ? value.repair : null;
  let repair: QueuedGameRepair | undefined;
  if (rawRepair) {
    const rawSlots = Array.isArray(rawRepair.vacancies) ? rawRepair.vacancies : [];
    const vacancies = rawSlots.flatMap((slot) => {
      if (!isObject(slot) || (slot.team !== "A" && slot.team !== "B") || (slot.index !== 0 && slot.index !== 1)) return [];
      return [{ team: slot.team, index: slot.index } as const];
    });
    const status = rawRepair.status === "unresolved" ? "unresolved" : rawRepair.status === "incomplete" ? "incomplete" : null;
    const duplicateSlot = new Set(vacancies.map((slot) => slot.team + ":" + slot.index)).size !== vacancies.length;
    const teamACount = vacancies.filter((slot) => slot.team === "A").length;
    const teamBCount = vacancies.filter((slot) => slot.team === "B").length;
    if (!status || duplicateSlot || vacancies.length + picked.length !== 4 || teamA.length + teamACount !== 2 || teamB.length + teamBCount !== 2 || new Set(picked).size !== picked.length) return null;
    repair = {
      status, vacancies,
      removedPlayerIds: Array.isArray(rawRepair.removedPlayerIds) ? rawRepair.removedPlayerIds.filter((id): id is string => typeof id === "string") : [],
      autoFixExcludedPlayerIds: Array.isArray(rawRepair.autoFixExcludedPlayerIds) ? rawRepair.autoFixExcludedPlayerIds.filter((id): id is string => typeof id === "string") : undefined,
      reason: typeof rawRepair.reason === "string" ? rawRepair.reason : undefined,
    };
  } else if (teamA.length !== 2 || teamB.length !== 2 || new Set(picked).size !== 4) return null;
  const createdAt = typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString();
  const queuePriorityAt = isObject(value.queuePriorityAt)
    ? Object.fromEntries(Object.entries(value.queuePriorityAt).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : undefined;
  return {
    id: typeof value.id === "string" && value.id ? value.id : createId(),
    sessionId:
      typeof value.sessionId === "string" ? value.sessionId : sessionId,
    teamA,
    teamB,
    createdAt,
    queuePriorityAt,
    repair,
    ranked: typeof value.ranked === "boolean" ? value.ranked : true,
    courtId: typeof value.courtId === "string" ? value.courtId : undefined,
    kingQueenAssignmentId:
      typeof value.kingQueenAssignmentId === "string"
        ? value.kingQueenAssignmentId
        : undefined,
  };
}

function sanitizeKingQueenAssignment(value: unknown): KingQueenAssignment | null {
  if (!isObject(value)) return null;
  const selectedPlayerIds = Array.isArray(value.selectedPlayerIds)
    ? value.selectedPlayerIds.filter((id): id is string => typeof id === "string")
    : [];
  const teamA = Array.isArray(value.teamA)
    ? value.teamA.filter((id): id is string => typeof id === "string")
    : [];
  const teamB = Array.isArray(value.teamB)
    ? value.teamB.filter((id): id is string => typeof id === "string")
    : [];
  if (selectedPlayerIds.length !== 4 || teamA.length !== 2 || teamB.length !== 2 || new Set([...teamA, ...teamB]).size !== 4 || !teamA.concat(teamB).every((id) => selectedPlayerIds.includes(id))) return null;
  const statuses: KingQueenAssignment["status"][] = ["proposed", "reserved", "failed", "playing", "completed", "canceled"];
  const status = statuses.includes(value.status as KingQueenAssignment["status"])
    ? (value.status as KingQueenAssignment["status"])
    : "proposed";
  return {
    id: typeof value.id === "string" && value.id ? value.id : createId(),
    status,
    queueSource: value.queueSource === "main" || value.queueSource === "king-queen" ? value.queueSource : undefined,
    selectedPlayerIds,
    teamA,
    teamB,
    courtId: typeof value.courtId === "string" ? value.courtId : "court-1",
    createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString(),
    queuedGameId: typeof value.queuedGameId === "string" ? value.queuedGameId : undefined,
    matchId: typeof value.matchId === "string" ? value.matchId : undefined,
    error: typeof value.error === "string" ? value.error : undefined,
  };
}

function sanitizeQueueEnteredAt(value: unknown): Record<string, string> {
  if (!isObject(value)) return {};
  const entries: Record<string, string> = {};
  for (const [playerId, timestamp] of Object.entries(value)) {
    if (typeof timestamp === "string" && timestamp) {
      entries[playerId] = timestamp;
    }
  }
  return entries;
}

function sanitizeKingQueenTeams(value: unknown, sessionPlayerIds: string[]): KingQueenTeam[] {
  if (!Array.isArray(value)) return [];
  const idsSeen = new Set<string>();
  const playersSeen = new Set<string>();
  return value.flatMap((raw): KingQueenTeam[] => {
    if (!isObject(raw) || typeof raw.id !== "string" || !raw.id) return [];
    const ids = Array.isArray(raw.playerIds)
      ? raw.playerIds.filter((id): id is string => typeof id === "string")
      : [];
    if (ids.length !== 2 || ids[0] === ids[1] || ids.some((id) => !sessionPlayerIds.includes(id)) || idsSeen.has(raw.id)) return [];
    const archivedAt = typeof raw.archivedAt === "string" ? raw.archivedAt : undefined;
    if (!archivedAt && ids.some((id) => playersSeen.has(id))) return [];
    idsSeen.add(raw.id);
    if (!archivedAt) ids.forEach((id) => playersSeen.add(id));
    return [{
      id: raw.id,
      name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 60) : "King & Queen team",
      playerIds: [ids[0]!, ids[1]!],
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
      archivedAt,
    }];
  });
}

function sanitizeKingQueenRotations(value: unknown, teamIds: Set<string>): KingQueenCourtRotation[] {
  if (!Array.isArray(value)) return [];
  const teamsSeen = new Set<string>();
  const courtsSeen = new Set<string>();
  return value.flatMap((raw): KingQueenCourtRotation[] => {
    if (!isObject(raw) || typeof raw.courtId !== "string" || !/^court-\d+$/.test(raw.courtId)) return [];
    if (courtsSeen.has(raw.courtId)) return [];
    courtsSeen.add(raw.courtId);
    const holderTeamId = typeof raw.holderTeamId === "string" && teamIds.has(raw.holderTeamId) && !teamsSeen.has(raw.holderTeamId) ? raw.holderTeamId : undefined;
    if (holderTeamId) teamsSeen.add(holderTeamId);
    const waitingTeamIds = Array.isArray(raw.waitingTeamIds)
      ? raw.waitingTeamIds.filter((id): id is string => {
          if (typeof id !== "string" || !teamIds.has(id) || teamsSeen.has(id)) return false;
          teamsSeen.add(id);
          return true;
        })
      : [];
    return [{
      courtId: raw.courtId,
      holderTeamId,
      waitingTeamIds: [...new Set(waitingTeamIds)],
    }];
  });
}

function canceledAtExit(tournament: OfficialTournament): string[] {
  return tournament.schedule.rounds.flatMap((round, r) => round.games
    .map((_, g) => roundRobinMatchId(tournament.schedule, r + 1, g + 1))
    .filter(id => tournament.play?.records[id]?.status !== "completed"));
}

function readTournamentArchives(raw: unknown): TournamentArchive[] {
  if (!Array.isArray(raw)) throw new Error("Invalid tournament history.");
  const ids = new Set<string>();
  for (const entry of raw as TournamentArchive[]) {
    const t = entry?.tournament;
    if (t?.lifecycle !== "round-robin" || !Array.isArray(t.teams) || !validSchedule(t.schedule, t.teams.map(team => team.id)) ||
        (t.play && !validPlay(t.schedule, t.play, entry.courtCount)) || !Array.isArray(entry.canceledMatchIds) ||
        entry.termination?.tournamentId !== t.schedule.id || ids.has(t.schedule.id)) throw new Error("Invalid archived tournament.");
    const canceled = canceledAtExit(t);
    const counts = progress(t.schedule, t.play);
    const event = entry.termination;
    if (event.from !== "round-robin" || event.lifecycle !== (canceled.length ? "force-ended" : "completed") ||
        event.completed !== counts.completed || event.live !== counts.live || event.remaining !== counts.scheduled ||
        !Number.isSafeInteger(event.at) || !event.actor || JSON.stringify(entry.canceledMatchIds) !== JSON.stringify(canceled)) {
      throw new Error("Invalid tournament termination record.");
    }
    ids.add(t.schedule.id);
  }
  return raw;
}

function sanitizeTournament(value: unknown, playerIds: Set<string>, courts: number): TournamentState | undefined {
  if (!isObject(value) || (value.lifecycle !== "registration" && value.lifecycle !== "round-robin")) return undefined;
  if (value.schemaVersion === 1 && value.lifecycle === "registration") {
    return { schemaVersion: 2, lifecycle: "registration", teams: [], nextTeamNumber: 1 };
  }
  if (value.schemaVersion !== 2 || !Array.isArray(value.teams)) return undefined;
  const teamIds = new Set<string>();
  const teamNumbers = new Set<number>();
  const assignedPlayers = new Set<string>();
  const teams: TournamentTeam[] = [];
  for (const rawTeam of value.teams) {
    if (!isObject(rawTeam) || typeof rawTeam.id !== "string" || !rawTeam.id ||
        !Number.isSafeInteger(rawTeam.teamNumber) || Number(rawTeam.teamNumber) < 1 ||
        !Array.isArray(rawTeam.playerIds) || rawTeam.playerIds.length !== 2 ||
        typeof rawTeam.playerIds[0] !== "string" || typeof rawTeam.playerIds[1] !== "string" ||
        rawTeam.playerIds[0] === rawTeam.playerIds[1] ||
        !playerIds.has(rawTeam.playerIds[0]) || !playerIds.has(rawTeam.playerIds[1]) ||
        teamIds.has(rawTeam.id) || teamNumbers.has(Number(rawTeam.teamNumber)) ||
        assignedPlayers.has(rawTeam.playerIds[0]) || assignedPlayers.has(rawTeam.playerIds[1])) continue;
    const teamNumber = Number(rawTeam.teamNumber);
    teamIds.add(rawTeam.id);
    teamNumbers.add(teamNumber);
    assignedPlayers.add(rawTeam.playerIds[0]);
    assignedPlayers.add(rawTeam.playerIds[1]);
    teams.push({
      id: rawTeam.id,
      teamNumber,
      name: typeof rawTeam.name === "string" ? rawTeam.name.trim().slice(0, 60) : `Team ${teamNumber}`,
      playerIds: [rawTeam.playerIds[0], rawTeam.playerIds[1]],
      createdAt: typeof rawTeam.createdAt === "string" ? rawTeam.createdAt : new Date().toISOString(),
    });
  }
  if (value.lifecycle === "round-robin") {
    if (teams.length !== value.teams.length || !validSchedule(value.schedule, teams.map(t => t.id))) throw new Error("Invalid saved tournament schedule.");
    if (value.play !== undefined && !validPlay(value.schedule,value.play,courts)) throw new Error("Invalid persisted tournament results.");
    return { play: value.play as TournamentPlay | undefined, schemaVersion: 2, lifecycle: "round-robin", teams, nextTeamNumber: Number(value.nextTeamNumber), schedule: value.schedule };
  }
  const maxTeamNumber = teams.reduce((max, team) => Math.max(max, team.teamNumber), 0);
  const requestedNextNumber = Number(value.nextTeamNumber);
  return {
    schemaVersion: 2,
    lifecycle: "registration",
    teams,
    nextTeamNumber: Number.isSafeInteger(requestedNextNumber) && requestedNextNumber > maxTeamNumber
      ? requestedNextNumber
      : maxTeamNumber + 1,
  };
}

function sanitizeSessions(value: unknown, registeredIds: Set<string> = new Set()): Session[] {
  if (!Array.isArray(value)) return [];
  const sessions: Session[] = [];
  for (const raw of value) {
    if (!isObject(raw)) continue;
    const ids = Array.isArray(raw.playerIds)
      ? raw.playerIds.filter((id): id is string => typeof id === "string")
      : [];
    const queue = Array.isArray(raw.waitingQueue)
      ? raw.waitingQueue.filter((id): id is string => typeof id === "string")
      : [];
    const rawKingQueenQueue = Array.isArray(raw.kingQueenWaitingQueue)
      ? raw.kingQueenWaitingQueue.filter((id): id is string => typeof id === "string")
      : null;
    const storedKingQueenQueue = [...new Set(rawKingQueenQueue ?? [])].filter((id) => ids.includes(id));
    const parsedAssignments = (Array.isArray(raw.kingQueenAssignments) ? raw.kingQueenAssignments : [])
      .map(sanitizeKingQueenAssignment)
      .filter((assignment): assignment is KingQueenAssignment => assignment !== null);
    /* One previous migration persisted exactly the four proposal players as
       the new queue. Detect that narrow legacy shape so it can be undone while
       retaining the proposal itself. Queues with additional entries are kept. */
    const pendingProposal = parsedAssignments.find((assignment) =>
      ["proposed", "failed"].includes(assignment.status) && !assignment.queuedGameId,
    );
    const autoMigratedProposalQueue = isKingQueenAvailable() && !!rawKingQueenQueue
      && raw.kingQueenQueueOrganizerManaged !== true
      && storedKingQueenQueue.length === 4
      && !!pendingProposal
      && storedKingQueenQueue.every((id, index) => id === pendingProposal.selectedPlayerIds[index]);
    const normalizedKingQueenQueue = autoMigratedProposalQueue ? [] : storedKingQueenQueue;
    const normalizedMainQueueBase = [...new Set(queue)].filter((id) => !isKingQueenAvailable() || !normalizedKingQueenQueue.includes(id));
    const restoredLegacyMainPlayers = autoMigratedProposalQueue
      ? pendingProposal!.selectedPlayerIds.filter((id) => ids.includes(id) && !normalizedMainQueueBase.includes(id))
      : [];
    const normalizedMainQueue = [...normalizedMainQueueBase, ...restoredLegacyMainPlayers];
    const assignments = parsedAssignments.map((assignment) => {
        if (!isKingQueenAvailable()) return assignment;
        if (autoMigratedProposalQueue && assignment.id === pendingProposal!.id) return { ...assignment, queueSource: "main" as const };
        if (assignment.queueSource) return assignment;
        if (rawKingQueenQueue === null) return { ...assignment, queueSource: "main" as const };
        const allInKingQueenQueue = assignment.selectedPlayerIds.every((id) => normalizedKingQueenQueue.includes(id));
        const allInMainQueue = assignment.selectedPlayerIds.every((id) => normalizedMainQueue.includes(id));
        return { ...assignment, queueSource: allInKingQueenQueue ? "king-queen" as const : allInMainQueue ? "main" as const : "king-queen" as const };
      });
    const sessionId =
      typeof raw.id === "string" && raw.id ? raw.id : createId();
    const legacySnapshotRaw = isObject(raw.legacyKingQueenSnapshot) ? raw.legacyKingQueenSnapshot : undefined;
    const legacySnapshot: LegacyKingQueenSnapshot | undefined = legacySnapshotRaw
      && typeof legacySnapshotRaw.migratedAt === "string"
      && Array.isArray(legacySnapshotRaw.waitingPlayerIds)
      ? {
          migratedAt: legacySnapshotRaw.migratedAt,
          waitingPlayerIds: legacySnapshotRaw.waitingPlayerIds.filter((id): id is string => typeof id === "string"),
          queuedGames: Array.isArray(legacySnapshotRaw.queuedGames) ? legacySnapshotRaw.queuedGames.map((game) => sanitizeQueuedGame(game, typeof raw.id === "string" ? raw.id : "legacy")).filter((game): game is QueuedGame => !!game) : [],
          assignments: Array.isArray(legacySnapshotRaw.assignments) ? legacySnapshotRaw.assignments.map(sanitizeKingQueenAssignment).filter((item): item is KingQueenAssignment => !!item) : [],
        }
      : undefined;
    const teams = sanitizeKingQueenTeams(raw.kingQueenTeams, ids);
    const teamsVersioned = raw.kingQueenVersion === 2;
    const legacyQueuedGames = Array.isArray(raw.queuedGames)
      ? raw.queuedGames.map((game) => sanitizeQueuedGame(game, typeof raw.id === "string" ? raw.id : "legacy"))
        .filter((game): game is QueuedGame => !!game && !!game.kingQueenAssignmentId)
      : [];
    const normalizedAssignments = assignments;
    const migratedLegacy = isKingQueenAvailable() && !teamsVersioned;
    const migratedQueue = migratedLegacy ? [
      ...normalizedKingQueenQueue,
      ...normalizedAssignments.filter((item) => ["proposed", "failed"].includes(item.status)).flatMap((item) => item.selectedPlayerIds),
      ...legacyQueuedGames.flatMap((game) => [...game.teamA, ...game.teamB]),
    ] : [];
    const occupiedByLiveMatches = new Set((Array.isArray(raw.matches) ? raw.matches : [])
      .filter((match) => isObject(match) && match.status === "live")
      .flatMap((match) => isObject(match) ? [
        ...(Array.isArray(match.teamA) ? match.teamA : []), ...(Array.isArray(match.teamB) ? match.teamB : []),
      ].filter((id): id is string => typeof id === "string") : []));
    const migratedMainQueue = [...new Set([
      ...normalizedMainQueue,
      ...migratedQueue.filter((id) => ids.includes(id) && !occupiedByLiveMatches.has(id)),
    ])];
    const rotations = teamsVersioned ? sanitizeKingQueenRotations(raw.kingQueenRotations, new Set(teams.map((team) => team.id))) : [];
    const archivedAssignments = migratedLegacy
      ? normalizedAssignments.map((item) => ["proposed", "reserved", "failed"].includes(item.status)
        ? { ...item, status: "canceled" as const, error: undefined }
        : item)
      : normalizedAssignments;
    const canceledGameIds = new Set(migratedLegacy ? legacyQueuedGames.map((game) => game.id) : []);
    sessions.push({
      id: sessionId,
      name:
        typeof raw.name === "string" && raw.name.trim()
          ? raw.name.trim().slice(0, 60)
          : "Open Play",
      format: "Doubles",
      courtCount: clampCourts(raw.courtCount, 12),
      pikolScoreIntegrationEnabled: raw.pikolScoreIntegrationEnabled === true,
      voiceMatchAnnouncerEnabled: raw.voiceMatchAnnouncerEnabled === true,
      voiceMatchAnnouncerVoice: normalizeVoiceAnnouncerVoice(raw.voiceMatchAnnouncerVoice),
      winnersVsLosersEnabled: raw.winnersVsLosersEnabled === true,
      socialMixerEnabled: raw.socialMixerEnabled === true,
      lockInPartnersEnabled: raw.lockInPartnersEnabled === true,
      lockInPartners: sanitizeLockInPartners(raw.lockInPartners, registeredIds),
      ...(raw.tournamentArchives !== undefined ? { tournamentArchives: readTournamentArchives(raw.tournamentArchives) } : {}),
      tournament: sanitizeTournament(raw.tournament, registeredIds, Number(raw.courtCount)),
      kingQueenEnabled: raw.kingQueenEnabled === true,
      playerIds: [...new Set(ids)],
      waitingQueue: migratedMainQueue,
      kingQueenWaitingQueue: migratedLegacy ? [] : normalizedKingQueenQueue,
      kingQueenQueueOrganizerManaged: raw.kingQueenQueueOrganizerManaged === true,
      queueEnteredAt: sanitizeQueueEnteredAt(raw.queueEnteredAt),
      createdAt:
        typeof raw.createdAt === "string"
          ? raw.createdAt
          : new Date().toISOString(),
      status: raw.status === "ended" ? "ended" : "active",
      matches: Array.isArray(raw.completedMatches)
        ? raw.completedMatches
            .map((match) => sanitizeMatch(match, sessionId))
            .filter((match): match is Match => match !== null)
        : Array.isArray(raw.matches)
          ? raw.matches
              .map((match) => sanitizeMatch(match, sessionId))
              .filter((match): match is Match => match !== null)
          : [],
      queuedGames: Array.isArray(raw.queuedGames)
        ? raw.queuedGames
            .map((game) => sanitizeQueuedGame(game, sessionId))
            .filter((game): game is QueuedGame => game !== null && !canceledGameIds.has(game.id))
        : [],
      kingQueenAssignments: archivedAssignments,
      kingQueenVersion: teamsVersioned ? 2 : isKingQueenAvailable() ? 2 : undefined,
      kingQueenTeams: teams,
      kingQueenRotations: rotations,
      legacyKingQueenSnapshot: legacySnapshot ?? (migratedLegacy && (normalizedKingQueenQueue.length > 0 || legacyQueuedGames.length > 0 || assignments.length > 0)
        ? { migratedAt: new Date().toISOString(), waitingPlayerIds: storedKingQueenQueue, queuedGames: legacyQueuedGames, assignments }
        : undefined),
    });
  }
  return sessions;
}

export function sanitizeLockInPartners(value: unknown, registeredIds: Set<string>): LockInPartner[] {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  const usedIds = new Set<string>();
  const result: LockInPartner[] = [];
  for (const raw of value) {
    if (!isObject(raw) || typeof raw.id !== "string" || !raw.id || typeof raw.player1Id !== "string" || typeof raw.player2Id !== "string" || raw.player1Id === raw.player2Id) continue;
    if (usedIds.has(raw.id) || !registeredIds.has(raw.player1Id) || !registeredIds.has(raw.player2Id) || used.has(raw.player1Id) || used.has(raw.player2Id)) continue;
    usedIds.add(raw.id);
    used.add(raw.player1Id); used.add(raw.player2Id);
    result.push({ id: raw.id, player1Id: raw.player1Id, player2Id: raw.player2Id, locked: raw.locked !== false });
  }
  return result;
}

/* Keeps every session's `queueEnteredAt` in lock-step with its `waitingQueue`:
   stamps freshly queued players with `now`, drops players who have left, and
   leaves untouched those still waiting (so a reorder never resets a timer). The
   state is returned unchanged when nothing needs adjusting, so callers can skip
   redundant persistence and re-renders. */
function reconcileQueueEntries(state: AppState, now: string): AppState {
  let changed = false;
  const sessions = state.sessions.map((session) => {
    const existing = session.queueEnteredAt ?? {};
    const next: Record<string, string> = {};
    for (const playerId of session.waitingQueue) {
      next[playerId] = existing[playerId] ?? now;
    }
    const ids = Object.keys(next);
    const unchanged =
      ids.length === Object.keys(existing).length &&
      ids.every((playerId) => existing[playerId] === next[playerId]);
    if (unchanged) return session;
    changed = true;
    return { ...session, queueEnteredAt: next };
  });
  return changed ? { ...state, sessions } : state;
}

function loadState(): AppState {
  const journal = readJson(KEY_ATOMIC_SNAPSHOT_JOURNAL);
  if (isObject(journal) && Array.isArray(journal.players) && Array.isArray(journal.sessions) && (journal.activeSessionId === null || typeof journal.activeSessionId === "string")) {
    const recoveredPlayers = sanitizePlayers(journal.players);
    const recoveredSessions = sanitizeSessions(journal.sessions, new Set(recoveredPlayers.map((player) => player.id)));
    const recoveredActive = typeof journal.activeSessionId === "string" && recoveredSessions.some((session) => session.id === journal.activeSessionId && session.status === "active")
      ? journal.activeSessionId
      : null;
    const recoveredState = reconcileQueueEntries({ players: recoveredPlayers, sessions: recoveredSessions, activeSessionId: recoveredActive }, new Date().toISOString());
    if (writeLocalSnapshot(recoveredState)) {
      try { window.localStorage.removeItem(storageKey(KEY_ATOMIC_SNAPSHOT_JOURNAL)); } catch { /* Keep recoverable commit record. */ }
    }
    return recoveredState;
  }
  const players = sanitizePlayers(readJson(KEY_PLAYERS));
  const sessions = sanitizeSessions(readJson(KEY_SESSIONS), new Set(players.map((player) => player.id)));
  /* The active-session key is stored as a bare id string, not JSON, so it
     must be read raw — JSON.parse on a uuid would throw and silently drop
     the active session on reload. */
  const activeCandidate = readRaw(KEY_ACTIVE);
  let activeSessionId: string | null = null;
  if (typeof activeCandidate === "string") {
    const match = sessions.find(
      (session) => session.id === activeCandidate && session.status === "active",
    );
    if (match) activeSessionId = match.id;
  }
  return reconcileQueueEntries(
    {
      players,
      sessions,
      activeSessionId,
    },
    new Date().toISOString(),
  );
}

function persist(state: AppState): void {
  if (readRaw(KEY_ATOMIC_SNAPSHOT_JOURNAL) !== null) {
    /* Finish a recoverable multi-record transaction before writing any later
       local change, so hydration can never replay an older journal over it. */
    persistAtomically(state);
    return;
  }
  try {
    window.localStorage.setItem(storageKey(KEY_PLAYERS), JSON.stringify(state.players));
    window.localStorage.setItem(storageKey(KEY_SESSIONS), JSON.stringify(state.sessions));
    if (state.activeSessionId) {
      window.localStorage.setItem(storageKey(KEY_ACTIVE), state.activeSessionId);
    } else {
      window.localStorage.removeItem(storageKey(KEY_ACTIVE));
    }
  } catch {
    /* Storage full or blocked — the in-memory state still works for this tab. */
  }
}

function writeLocalSnapshot(state: AppState): boolean {
  try {
    window.localStorage.setItem(storageKey(KEY_PLAYERS), JSON.stringify(state.players));
    window.localStorage.setItem(storageKey(KEY_SESSIONS), JSON.stringify(state.sessions));
    if (state.activeSessionId) window.localStorage.setItem(storageKey(KEY_ACTIVE), state.activeSessionId);
    else window.localStorage.removeItem(storageKey(KEY_ACTIVE));
    return true;
  } catch {
    return false;
  }
}

function persistAtomically(state: AppState): boolean {
  const serialized = JSON.stringify(state);
  try {
    window.localStorage.setItem(storageKey(KEY_ATOMIC_SNAPSHOT_JOURNAL), serialized);
  } catch {
    return readRaw(KEY_ATOMIC_SNAPSHOT_JOURNAL) === serialized;
  }
  if (writeLocalSnapshot(state)) {
    try { window.localStorage.removeItem(storageKey(KEY_ATOMIC_SNAPSHOT_JOURNAL)); } catch { /* Recovery is idempotent; keep the journal. */ }
  }
  /* The journal itself is the durable commit record. A later load completes
     the regular per-key writes if the browser interrupted this operation. */
  return readRaw(KEY_ATOMIC_SNAPSHOT_JOURNAL) === serialized || readRaw(KEY_ATOMIC_SNAPSHOT_JOURNAL) === null;
}

/* Reloads the latest persisted state into this tab and wakes subscribers. Used
   when another tab announces a change; coalesced so a burst of signals (a
   `storage` event and a channel message together) refreshes only once. */
function scheduleExternalRefresh(): void {
  if (refreshQueued) return;
  refreshQueued = true;
  queueMicrotask(() => {
    refreshQueued = false;
    if (serverPersistence) return;
    cache = loadState();
    notifyListeners();
  });
}

/* Binds the cross-tab signals exactly once per tab. `storage` fires in other
   tabs when localStorage changes; BroadcastChannel delivers the same intent
   immediately and covers browsers where storage events are unreliable. */
function bindCrossTab(): void {
  if (crossTabBound || typeof window === "undefined") return;
  crossTabBound = true;

  window.addEventListener("storage", (event) => {
    if (serverPersistence) return;
    if (
      event.key === null ||
      event.key === storageKey(KEY_SESSIONS) ||
      event.key === storageKey(KEY_PLAYERS) ||
      event.key === storageKey(KEY_ACTIVE)
    ) {
      scheduleExternalRefresh();
    }
  });

  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", () => scheduleExternalRefresh());
    } catch {
      /* BroadcastChannel is unavailable — the storage event is the fallback. */
      channel = null;
    }
  }
}

/* Tells other tabs that committed state changed. The posting tab's own storage
   event does not fire locally, so this is purely an outbound signal. */
function announce(): void {
  try {
    channel?.postMessage({ type: "state" });
  } catch {
    /* Channel already closed — other tabs still get the storage event. */
  }
}

let pendingReviewSerialized: string | null = null;

function pendingIntentValue(): PendingOperationalIntent | null {
  if (!serverPersistence || pendingServerCommits.length === 0) return null;
  return {
    venueId: serverPersistence.venueId,
    createdAt: new Date().toISOString(),
    expectedVersion: serverPersistence.version,
    controllerGeneration: serverPersistence.controllerGeneration,
    operations: pendingServerCommits.map((operation) => ({ ...operation })),
  };
}

function persistPendingIntent(): void {
  if (typeof window === "undefined" || !serverPersistence) return;
  const value = pendingIntentValue();
  if (!value) return;
  try {
    const serialized = JSON.stringify(value);
    window.localStorage.setItem(storageKey(KEY_PENDING_OPERATIONAL_INTENT), serialized);
    pendingReviewSerialized = serialized;
  } catch {
    /* The in-memory intent remains available for download during this visit. */
  }
}

function clearPersistedPendingIntent(): void {
  pendingReviewSerialized = null;
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(storageKey(KEY_PENDING_OPERATIONAL_INTENT)); } catch { /* Keep the in-memory state authoritative. */ }
}

function publishServerStatus(state: OperationalSyncState, message?: string): void {
  publishOperationalSyncStatus({
    mode: "server",
    state,
    venueId: serverPersistence?.venueId,
    venueName: serverPersistence?.venueName,
    version: serverPersistence?.version ?? 0,
    pendingCount: pendingServerCommits.length || (pendingReviewSerialized ? 1 : 0),
    message,
  });
}

async function flushServerCommits(): Promise<void> {
  const context = serverPersistence;
  if (!context || serverWriteInFlight || serverWriteBlocked || recoveredPendingIntent) return;
  serverWriteInFlight = true;
  try {
    while (serverPersistence === context && pendingServerCommits.length > 0 && !serverWriteBlocked) {
      const operation = pendingServerCommits[0]!;
      persistPendingIntent();
      publishServerStatus("saving", "Saving to the selected venue.");
      let result: Awaited<ReturnType<ServerPersistenceWriter>>;
      try {
        result = await context.write(
          operation.snapshot,
          context.version,
          operation.idempotencyKey,
          operation.operationType,
          context.controllerGeneration,
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message.toLowerCase() : "";
        const state: OperationalSyncState = detail.includes("conflict") || detail.includes("another update")
          ? "conflict"
          : detail.includes("controller") || detail.includes("venue access") || detail.includes("session authorization") || detail.includes("unauthorized")
            ? "unauthorized"
            : error instanceof TypeError || detail.includes("network") || detail.includes("fetch")
              ? "offline"
              : "error";
        serverWriteBlocked = true;
        persistPendingIntent();
        publishServerStatus(state, state === "offline"
          ? "The server could not be reached. This change is not committed; review or retry it explicitly."
          : state === "conflict"
            ? "The server state changed. This change is not committed; reload the latest venue state before continuing."
            : state === "unauthorized"
              ? "Venue control is no longer valid here. This change is not committed and will not be replayed."
              : "The server rejected this change. It remains uncommitted for review.");
        break;
      }

      if (serverPersistence !== context) return;
      if (!result.ok) {
        serverWriteBlocked = true;
        persistPendingIntent();
        publishServerStatus(result.state, result.message);
        break;
      }
      if (!Number.isSafeInteger(result.version) || result.version < context.version + 1) {
        serverWriteBlocked = true;
        persistPendingIntent();
        publishServerStatus("conflict", "The server returned an unexpected state revision. Reload the venue before continuing.");
        break;
      }

      context.version = result.version;
      pendingServerCommits.shift();
      serverCommittedState = operation.snapshot;
      cache = operation.snapshot;
      if (pendingServerCommits.length === 0) {
        clearPersistedPendingIntent();
        publishServerStatus("saved", "All changes are saved to the server.");
      } else {
        persistPendingIntent();
        publishServerStatus("saving", "Saving remaining changes to the server.");
      }
      notifyListeners();
      announce();
    }
  } finally {
    serverWriteInFlight = false;
  }
}

export function enableServerOperationalPersistence(options: {
  venueId: string;
  venueName: string;
  snapshot: AppState | null;
  version: number;
  controllerGeneration: number;
  actorId?: string;
  write: ServerPersistenceWriter;
}): void {
  if (!Number.isSafeInteger(options.version) || options.version < 0 || !Number.isSafeInteger(options.controllerGeneration) || options.controllerGeneration < 1) {
    throw new Error("Server persistence revision or controller generation is invalid.");
  }
  if (options.snapshot) {
    const validation = analyzeMigrationSnapshot(options.snapshot);
    if (!validation.ok) throw new Error(`Server snapshot is not safe to hydrate: ${validation.issues.join(" ")}`);
  } else if (options.version !== 0) {
    throw new Error("The server reports a saved revision without an operational snapshot.");
  }

  const initialState = options.snapshot ?? EMPTY_STATE;
  const context: ServerPersistenceContext = {
    venueId: options.venueId,
    venueName: options.venueName,
    controllerGeneration: options.controllerGeneration,
    actorId: options.actorId,
    version: options.version,
    write: options.write,
  };
  serverPersistence = context;
  serverCommittedState = initialState;
  pendingServerCommits = [];
  recoveredPendingIntent = false;
  serverWriteBlocked = false;
  serverWriteInFlight = false;
  cache = initialState;
  cacheScope = storageScope();
  const pendingRaw = readRaw(KEY_PENDING_OPERATIONAL_INTENT);
  pendingReviewSerialized = pendingRaw;
  if (pendingRaw) {
    recoveredPendingIntent = true;
    serverWriteBlocked = true;
    publishServerStatus("review", "Unsent browser intent was not replayed. Download or discard it before editing this venue.");
  } else {
    publishServerStatus("saved", options.snapshot ? "Loaded the latest committed venue state." : "No server snapshot exists yet. Browser data was not imported.");
  }
  bindCrossTab();
  notifyListeners();
}

export function disableServerOperationalPersistence(): void {
  if (!serverPersistence) return;
  serverPersistence = null;
  serverCommittedState = null;
  pendingServerCommits = [];
  pendingReviewSerialized = null;
  recoveredPendingIntent = false;
  serverWriteBlocked = false;
  serverWriteInFlight = false;
  cache = null;
  cacheScope = null;
  publishOperationalSyncStatus(LOCAL_SYNC_STATUS);
}

export function getOperationalSyncStatus(): OperationalSyncStatus {
  return operationalSyncStatus;
}

export function failServerOperationalInitialization(venueId: string, venueName: string, message: string): void {
  publishOperationalSyncStatus({ mode: "server", state: "error", venueId, venueName, version: 0, pendingCount: 0, message });
}

export function getServerOperationalMode(): boolean {
  return operationalSyncStatus.mode === "server";
}

export function getPendingOperationalIntent(): string | null {
  return pendingIntentValue() ? JSON.stringify(pendingIntentValue()) : pendingReviewSerialized;
}

export function retryPendingOperationalSave(): void {
  if (!serverPersistence || serverWriteInFlight || !["offline", "error"].includes(operationalSyncStatus.state)) return;
  serverWriteBlocked = false;
  publishServerStatus("saving", "Retrying the same operation with its original idempotency key.");
  void flushServerCommits();
}

export function discardPendingOperationalIntent(): void {
  if (!serverPersistence || serverWriteInFlight) return;
  pendingServerCommits = [];
  recoveredPendingIntent = false;
  serverWriteBlocked = false;
  clearPersistedPendingIntent();
  publishServerStatus("saved", "Unsaved intent was discarded. The displayed state remains the last server-committed snapshot.");
}

export function getSnapshot(): AppState {
  const currentScope = storageScope();
  if (cacheScope !== currentScope) {
    cacheScope = currentScope;
    cache = serverPersistence ? serverCommittedState ?? EMPTY_STATE : null;
  }
  if (cache === null) {
    cache = typeof window === "undefined" ? EMPTY_STATE : loadState();
  }
  return cache;
}

function getMutationSnapshot(): AppState {
  return serverPersistence
    ? pendingServerCommits.at(-1)?.snapshot ?? serverCommittedState ?? EMPTY_STATE
    : getSnapshot();
}

export function getServerSnapshot(): AppState {
  return EMPTY_STATE;
}

export function subscribe(listener: () => void): () => void {
  bindCrossTab();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function commit(next: AppState): void {
  const reconciled = reconcileQueueEntries(next, new Date().toISOString());
  if (serverPersistence) {
    if (serverWriteBlocked || recoveredPendingIntent) return;
    pendingServerCommits.push({
      idempotencyKey: createUuid(),
      operationType: "wrenque_operational_update",
      snapshot: reconciled,
    });
    persistPendingIntent();
    publishServerStatus("saving", "Saving this change to the selected venue.");
    void flushServerCommits();
    return;
  }
  cache = reconciled;
  persist(reconciled);
  bindCrossTab();
  announce();
  notifyListeners();
}

function commitAtomically(next: AppState, operationType = "tournament_team_registration"): boolean {
  const reconciled = reconcileQueueEntries(next, new Date().toISOString());
  if (serverPersistence) {
    if (serverWriteBlocked || recoveredPendingIntent) return false;
    pendingServerCommits.push({
      idempotencyKey: createUuid(),
      operationType,
      snapshot: reconciled,
    });
    persistPendingIntent();
    publishServerStatus("saving", "Saving the tournament team and player profiles to the selected venue.");
    void flushServerCommits();
    return true;
  }
  if (typeof window === "undefined" || !persistAtomically(reconciled)) return false;
  cache = reconciled;
  bindCrossTab();
  announce();
  notifyListeners();
  return true;
}

/* ---- Derived selectors ------------------------------------------------ */

export function getActiveSession(state: AppState): Session | undefined {
  if (!state.activeSessionId) return undefined;
  return state.sessions.find(
    (session) =>
      session.id === state.activeSessionId && session.status === "active",
  );
}

export function isTournamentRegistrationActive(session: Session | undefined): boolean {
  return (session?.tournament?.schemaVersion === 1 || session?.tournament?.schemaVersion === 2) && session.tournament.lifecycle === "registration";
}

export type TournamentActivationCheck =
  | { ok: true }
  | { ok: false; reason: "changed" | "no-session" | "live-matches" | "persistence" | "king-queen" | "already-active" | "registration-only"; courtNames?: string[] };

function inspectTournamentActivation(state: AppState): TournamentActivationCheck {
  const active = getActiveSession(state);
  if (!active) return { ok: false, reason: "no-session" };
  if (active.tournament) return { ok: false, reason: "already-active" };
  const liveMatches = getLiveMatches(active);
  if (liveMatches.length > 0) {
    const liveCourtIds = new Set(liveMatches.map((match) => match.courtId));
    const courtNames = getCourts(active).filter((court) => liveCourtIds.has(court.id)).map((court) => court.name);
    return { ok: false, reason: "live-matches", courtNames };
  }
  if (operationalSyncStatus.mode === "server" && operationalSyncStatus.state !== "saved") {
    return { ok: false, reason: "persistence" };
  }
  /* Clearing Game Queue must not orphan a King & Queen proposal or court
     reservation. Resolve those through their own workflow before switching. */
  if (active.queuedGames.some((game) => !!game.kingQueenAssignmentId) ||
      getKingQueenAssignments(active).some((assignment) => ["proposed", "reserved", "failed", "playing"].includes(assignment.status))) {
    return { ok: false, reason: "king-queen" };
  }
  return { ok: true };
}

export function checkTournamentActivation(): TournamentActivationCheck {
  return inspectTournamentActivation(getMutationSnapshot());
}

export type TournamentActivationResult = TournamentActivationCheck;

/** Begin fixed-team registration for the active Open Play session. */
export function activateTournamentRegistration(): TournamentActivationResult {
  const state = getMutationSnapshot();
  const check = inspectTournamentActivation(state);
  if (!check.ok) return check;
  const active = getActiveSession(state)!;
  if (!commitAtomically({
    ...state,
    sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, tournament: { schemaVersion: 2 as const, lifecycle: "registration" as const, teams: [], nextTeamNumber: 1 }, waitingQueue: [], queuedGames: [] }
      : session),
  }, "tournament_mode_activation")) return { ok: false, reason: "persistence" };
  return { ok: true };
}

export function deactivateTournamentRegistration(expectedSessionId: string): TournamentActivationResult {
  const state = getMutationSnapshot();
  const session = getActiveSession(state);
  if (!session || session.id !== expectedSessionId || !isTournamentRegistrationActive(session)) {
    return { ok: false, reason: "registration-only" };
  }
  if (session.matches.some(match => match.status !== "completed" && match.status !== "voided")) {
    return { ok: false, reason: "live-matches" };
  }
  if (!isTournamentMutationSafe()) return { ok: false, reason: "persistence" };
  const restored = { ...session, waitingQueue: [], queuedGames: [] };
  delete restored.tournament;
  const sessions = state.sessions.map(row => row.id === session.id ? restored : row);
  return commitAtomically({ ...state, sessions }, "tournament_mode_deactivation")
    ? { ok: true } : { ok: false, reason: "persistence" };
}

export function endOfficialTournament(sessionId: string, reviewedTournament: string): TournamentActivationResult {
  const state = getMutationSnapshot();
  const session = getActiveSession(state);
  const tournament = session?.tournament;
  if (!session || session.id !== sessionId || tournament?.lifecycle !== "round-robin" ||
      JSON.stringify(tournament) !== reviewedTournament) return { ok: false, reason: "changed" };
  if (!isTournamentMutationSafe() || (serverPersistence && !serverPersistence.actorId)) return { ok: false, reason: "persistence" };
  const id = tournament.schedule.id;
  if (session.tournamentArchives?.some(entry => entry.termination.tournamentId === id)) return { ok: false, reason: "changed" };
  const { completed, live, scheduled } = progress(tournament.schedule, tournament.play);
  const canceledMatchIds = canceledAtExit(tournament);
  const archive: TournamentArchive = {
    name: session.name, courtCount: session.courtCount, tournament, canceledMatchIds,
    termination: { tournamentId: id, from: "round-robin", lifecycle: canceledMatchIds.length ? "force-ended" : "completed",
      completed, live, remaining: scheduled, at: Date.now(), actor: serverPersistence?.actorId ?? "Local organizer",
      venue: serverPersistence?.venueId ?? null, generation: serverPersistence?.controllerGeneration ?? null },
  };
  const restored = { ...session, tournamentArchives: [...(session.tournamentArchives ?? []), archive] };
  delete restored.tournament;
  return commitAtomically({ ...state, sessions: state.sessions.map(row => row.id === sessionId ? restored : row) }, "round_robin_end")
    ? { ok: true } : { ok: false, reason: "persistence" };
}

export function startTournament(sessionId: string, reviewedRoster: string, rules: Rules = defaultRules): string | null {
  const state = getMutationSnapshot();
  const session = getActiveSession(state);
  const tournament = session?.tournament;
  if (!session || session.id !== sessionId || tournament?.lifecycle !== "registration") return "Tournament registration is no longer open.";
  if (JSON.stringify(tournament) !== reviewedRoster) return "The roster changed. Close this dialog and review the updated teams.";
  if (!isTournamentMutationSafe()) return "Resolve the venue save status before starting.";
  if (session.courtCount < 1 || getLiveMatches(session).length) return "At least one configured court and no live matches are required.";
  const teams = tournament.teams;
  if (teams.length < 4) return "Register at least four teams.";
  const analysis = analyzeMigrationSnapshot(state);
  if (!analysis.ok) return analysis.issues[0] ?? "Invalid tournament roster.";
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  const matches = teams.length * (teams.length - 1) / 2;
  // Budget for two UUIDs per game, JSONB separators, round objects and odd-team byes.
  const roundCount = teams.length - 1 + teams.length % 2;
  const snapshotBudget = bytes(state) + matches * 84 + roundCount * (teams.length % 2 ? 70 : 36) + 128;
  if (snapshotBudget > 5_000_000) return "The schedule exceeds venue storage capacity.";
  const schedule = { id: createUuid(), startedAt: Date.now(), rounds: circleSchedule(teams.map(team => team.id)) };
  if (!validRules(rules)) return "Invalid tournament scoring rules.";
  const nextTournament: TournamentState = { ...tournament, schemaVersion: 2, lifecycle: "round-robin", schedule, play: { rules, records: {} } };
  const next = { ...state, sessions: state.sessions.map(row => row.id === session.id ? { ...row, tournament: nextTournament } : row) };
  if (bytes(next) > 5_000_000) return "The schedule exceeds venue storage capacity.";
  return commitAtomically(next, "round_robin_start") ? null : "The schedule could not be saved.";
}

type PlayAction = { kind: "configure"; rules: Rules } | ({ r: number; g: number; court: number } & (
  { kind: "start"; revision?:number } | {kind:"cancel";started:number;reason:string;explanation:string}
  | {kind:"correct";started:number;revision:number;reason:string;a:number;b:number} | { kind: "finish"; started: number; a: number; b: number }
));
export function applyTournamentAction(tournamentId: string, action: PlayAction): string | null {
  const state = getMutationSnapshot();
  const session = getActiveSession(state);
  const t = session?.tournament;
  if (!session || t?.lifecycle !== "round-robin" || t.schedule.id !== tournamentId) return "Tournament changed. Reopen the match.";
  if (!isTournamentMutationSafe()) return "Resolve the venue save status before continuing.";
  let play: TournamentPlay;
  if (action.kind === "configure") {
    if (t.play || !validRules(action.rules)) return "Scoring rules cannot be changed.";
    play = { rules: action.rules, records: {} };
  } else {
    if (!t.play) return "Confirm tournament scoring rules first.";
    const { r, g, court } = action;
    const pair = t.schedule.rounds[r-1]?.games[g-1];
    if (!pair || !Number.isInteger(court) || court < 1 || court > session.courtCount) return "Invalid match or court.";
    const id = roundRobinMatchId(t.schedule,r,g);
    const before = t.play.records[id];
    const history=(t.play.audit ?? []).filter(e=>e.match===id);
    let record: Execution | null;
    if (action.kind === "start") {
      if ((action.revision ?? 0)!==history.length || before || progress(t.schedule,t.play).round !== r-1) return "This match is not eligible to start.";
      if (Object.values(t.play.records).some(v=>v.status === "live" && v.court === court)) return "Court is occupied.";
      record = { status: "live", court, started: Math.max(Date.now(),(history.at(-1)?.before.started ?? 0)+1) };
    } else if(action.kind==="cancel" || action.kind==="correct") {
      if (!before || before.court!==court || before.started!==action.started) return "Match execution changed. Review it again.";
      const reason=action.reason.trim();
      if(!reason || reason.length>500) return "Enter a reason of up to 500 characters.";
      if(action.kind==="cancel"){
        if(before.status!=="live" || !cancelReasons.some(v=>v===reason) || action.explanation.length>500 ||
          (reason==="Other" && !action.explanation.trim())) return "Select a valid cancellation reason and explain Other.";
        record=null;
      } else {
        if(before.status!=="completed" || action.revision!==history.length) return "Result changed. Reopen the latest result.";
        if(!validFinal(action.a,action.b,t.play.rules) || (before.a===action.a && before.b===action.b)) return "Enter a different valid final score.";
        record={...before,a:action.a,b:action.b,winner:pair[action.a>action.b?0:1]};
      }
    } else {
      if (before?.status !== "live" || before.court !== court || before.started !== action.started) return "This court assignment has changed.";
      if (!validFinal(action.a,action.b,t.play.rules)) return "Enter a valid final score.";
      record = { ...before, status: "completed", a: action.a,b:action.b,winner:pair[action.a>action.b?0:1],finished:Math.max(before.started,Date.now()) };
    }
    const records={...t.play.records};
    if(record) records[id]=record; else delete records[id];
    play={...t.play,records};
    if((action.kind==="correct" || action.kind==="cancel") && before){
      if(serverPersistence && !serverPersistence.actorId) return "Organizer identity unavailable.";
      play.audit=[...(t.play.audit ?? []),{id:createUuid(),match:id,before,after:record,
        at:Math.max(Date.now(),before.started,before.status==="completed"?before.finished:0,history.at(-1)?.at ?? 0),
        actor:serverPersistence?.actorId ?? "Local organizer",generation:serverPersistence?.controllerGeneration ?? null,
        reason:action.reason.trim(),explanation:action.kind==="cancel"?action.explanation.trim():""}];
    }
  }
  const sessions = state.sessions.map(row=>row.id===session.id?{...session,tournament:{...t,play}}:row);
  return commitAtomically({...state,sessions},"round_robin_"+action.kind) ? null : "Could not save tournament operation.";
}

function isTournamentMutationSafe(): boolean {
  return operationalSyncStatus.mode !== "server" || operationalSyncStatus.state === "saved";
}

function saveTournamentTeam(teamId: string | null, input: TournamentTeamInput): TournamentTeamMutationResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isTournamentRegistrationActive(active) || !active.tournament) return { ok: false, error: "Tournament Registration is not active." };
  if (!isTournamentMutationSafe()) return { ok: false, error: "Wait until venue data is safely saved before changing tournament teams." };
  const tournament = active.tournament.schemaVersion === 2
    ? active.tournament
    : { schemaVersion: 2 as const, lifecycle: "registration" as const, teams: [], nextTeamNumber: 1 };
  const existing = teamId ? tournament.teams.find((team) => team.id === teamId) : undefined;
  if (teamId && !existing) return { ok: false, error: "This tournament team no longer exists. Refresh and try again." };
  const reserved = new Set(tournament.teams
    .filter((team) => team.id !== teamId)
    .flatMap((team) => team.playerIds));
  const names = input.name?.trim() ?? "";
  if (names.length > 60) return { ok: false, error: "Team name must be 60 characters or fewer." };
  const resolvedPlayers: Player[] = [];
  const resolvedIds: string[] = [];
  const newNames = new Set<string>();
  for (const slot of [input.player1, input.player2]) {
    if (slot.kind === "saved") {
      if (!state.players.some((player) => player.id === slot.playerId)) return { ok: false, error: "Select a saved player from this venue." };
      if (reserved.has(slot.playerId)) return { ok: false, error: "That player is already registered on another tournament team." };
      resolvedIds.push(slot.playerId);
      continue;
    }
    const name = slot.name.trim();
    if (!name) return { ok: false, error: "Both tournament players need a valid name." };
    if (!isSkillLevel(slot.skillLevel)) return { ok: false, error: "Choose a valid skill level for both players." };
    const normalized = name.toLowerCase();
    if (newNames.has(normalized) || isPlayerNameTaken(state, name)) return { ok: false, error: duplicateNameError(name) };
    newNames.add(normalized);
    const player: Player = { id: createId(), name: name.slice(0, 60), skillLevel: slot.skillLevel, createdAt: new Date().toISOString() };
    resolvedPlayers.push(player);
    resolvedIds.push(player.id);
  }
  if (resolvedIds.length !== 2 || resolvedIds[0] === resolvedIds[1]) return { ok: false, error: "Choose two different players for this team." };

  const teamNumber = existing?.teamNumber ?? tournament.nextTeamNumber;
  const team: TournamentTeam = {
    id: existing?.id ?? createId(),
    teamNumber,
    name: names || existing?.name || `Team ${teamNumber}`,
    playerIds: [resolvedIds[0]!, resolvedIds[1]!],
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  const teams = existing
    ? tournament.teams.map((item) => item.id === existing.id ? team : item)
    : [...tournament.teams, team];
  const nextTournament: TournamentState = {
    schemaVersion: 2,
    lifecycle: "registration",
    teams,
    nextTeamNumber: existing ? tournament.nextTeamNumber : teamNumber + 1,
  };
  if (!commitAtomically({
    ...state,
    players: [...state.players, ...resolvedPlayers],
    sessions: state.sessions.map((session) => session.id === active.id ? { ...session, tournament: nextTournament } : session),
  })) return { ok: false, error: "The team and player profiles could not be committed safely. No registration was applied." };
  return { ok: true, team };
}

export function registerTournamentTeam(input: TournamentTeamInput): TournamentTeamMutationResult {
  return saveTournamentTeam(null, input);
}

export function editTournamentTeam(teamId: string, input: TournamentTeamInput): TournamentTeamMutationResult {
  return saveTournamentTeam(teamId, input);
}

export function removeTournamentTeam(teamId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isTournamentRegistrationActive(active) || !active.tournament || !isTournamentMutationSafe()) return false;
  const tournament = active.tournament.schemaVersion === 2
    ? active.tournament
    : { schemaVersion: 2 as const, lifecycle: "registration" as const, teams: [], nextTeamNumber: 1 };
  if (!tournament.teams.some((team) => team.id === teamId)) return false;
  if (!commitAtomically({
    ...state,
    sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, tournament: { ...tournament, teams: tournament.teams.filter((team) => team.id !== teamId) } }
      : session),
  })) return false;
  return true;
}

export function getPlayer(
  state: AppState,
  playerId: string,
): Player | undefined {
  return state.players.find((player) => player.id === playerId);
}

/* Player names are unique across the single global player registry (all saved
   records — waiting, playing, or inactive — share one list; see the store's
   storage keys). Comparison trims surrounding whitespace and ignores case so
   Alex, alex and ALEX collide. Pass `excludePlayerId` when validating an edit
   so a player may keep their own unchanged name. */
export function isPlayerNameTaken(
  state: AppState,
  name: string,
  excludePlayerId?: string,
): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return state.players.some(
    (player) =>
      player.id !== excludePlayerId &&
      player.name.trim().toLowerCase() === normalized,
  );
}

/* Standard copy shown beside the name field when a duplicate is rejected. */
export function duplicateNameError(name: string): string {
  const trimmed = name.trim();
  return `${trimmed} already exists. Please enter a different player name, such as ${trimmed} S.`;
}

export function isInSession(state: AppState, playerId: string): boolean {
  const session = getActiveSession(state);
  return session ? session.playerIds.includes(playerId) : false;
}

export function getLiveMatches(session: Session | undefined): Match[] {
  return session ? session.matches.filter((m) => m.status === "live") : [];
}

export function getPlayingPlayerIds(session: Session | undefined): string[] {
  const ids = new Set<string>();
  for (const match of getLiveMatches(session)) {
    for (const playerId of match.teamA) ids.add(playerId);
    for (const playerId of match.teamB) ids.add(playerId);
  }
  return [...ids];
}

export function isPlayerPlaying(
  session: Session | undefined,
  playerId: string,
): boolean {
  return session
    ? getPlayingPlayerIds(session).includes(playerId)
    : false;
}

/* ---- Game queue selectors ---------------------------------------------- */

export function getQueuedGames(session: Session | undefined): QueuedGame[] {
  return session ? session.queuedGames : [];
}

export function getKingQueenTeams(session: Session | undefined): KingQueenTeam[] {
  return (session?.kingQueenTeams ?? []).filter((team) => !team.archivedAt);
}

export function getKingQueenRotations(session: Session | undefined): KingQueenCourtRotation[] {
  if (!session) return [];
  const stored = session.kingQueenRotations ?? [];
  const byId = new Map(stored.map((rotation) => [rotation.courtId, rotation]));
  return [
    ...getCourts(session).map((court) => byId.get(court.id) ?? { courtId: court.id, waitingTeamIds: [] }),
    ...stored.filter((rotation) => !getCourts(session).some((court) => court.id === rotation.courtId)),
  ];
}

export function getKingQueenRotation(session: Session | undefined, courtId: string): KingQueenCourtRotation | undefined {
  return getKingQueenRotations(session).find((rotation) => rotation.courtId === courtId);
}

export function getKingQueenActiveMatch(session: Session | undefined, courtId: string): Match | undefined {
  return session?.matches.find((match) => match.status === "live" && match.courtId === courtId && !!match.kingQueenTeamAId && !!match.kingQueenTeamBId);
}

export function getKingQueenTeamPlayerIds(session: Session | undefined, exceptTeamId?: string): string[] {
  return [...new Set(getKingQueenTeams(session).filter((team) => team.id !== exceptTeamId).flatMap((team) => team.playerIds))];
}

export function getKingQueenTeamEligiblePlayerIds(session: Session | undefined, exceptTeamId?: string): string[] {
  if (!session) return [];
  const unavailable = new Set([...getPlayingPlayerIds(session), ...getQueuedPlayerIds(session)]);
  const members = new Set(getKingQueenTeamPlayerIds(session, exceptTeamId));
  return session.playerIds.filter((id) => !unavailable.has(id) && !members.has(id));
}

export function getKingQueenTeamCourt(session: Session | undefined, teamId: string): string | undefined {
  const rotation = getKingQueenRotations(session).find((item) => item.holderTeamId === teamId || item.waitingTeamIds.includes(teamId));
  return rotation?.courtId;
}

export function getKingQueenNextChallenger(session: Session | undefined, courtId: string): KingQueenTeam | undefined {
  const rotation = getKingQueenRotation(session, courtId);
  const head = rotation?.waitingTeamIds[0];
  return head ? getKingQueenTeams(session).find((team) => team.id === head) : undefined;
}

const ACTIVE_KING_QUEEN_STATUSES: KingQueenAssignment["status"][] = ["proposed", "reserved", "failed"];

export function getKingQueenAssignments(session: Session | undefined): KingQueenAssignment[] {
  return session?.kingQueenAssignments ?? [];
}

export function getPendingKingQueenPlayerIds(session: Session | undefined): string[] {
  return [...new Set(getKingQueenAssignments(session)
    .filter((item) => ["proposed", "failed"].includes(item.status) && !item.queuedGameId)
    .flatMap((item) => item.selectedPlayerIds))];
}

export function isKingQueenPlayerPending(session: Session | undefined, playerId: string): boolean {
  return getPendingKingQueenPlayerIds(session).includes(playerId);
}

export function getActiveKingQueenAssignment(session: Session | undefined): KingQueenAssignment | undefined {
  return getKingQueenAssignments(session).find((assignment) => assignment.status === "proposed")
    ?? getKingQueenAssignments(session).find((assignment) => assignment.status === "failed" && !assignment.queuedGameId)
    ?? getKingQueenAssignments(session).find((assignment) => assignment.status === "failed" && !!assignment.queuedGameId)
    ?? getKingQueenAssignments(session).find((assignment) => ACTIVE_KING_QUEEN_STATUSES.includes(assignment.status));
}

export function getKingQueenCourtAssignment(session: Session | undefined, courtId: string): KingQueenAssignment | undefined {
  return getKingQueenAssignments(session).find((assignment) => assignment.courtId === courtId && ACTIVE_KING_QUEEN_STATUSES.includes(assignment.status));
}

export function getKingQueenAvailableCourts(session: Session | undefined, excludeAssignmentId?: string): CourtInfo[] {
  if (!session) return [];
  const reserved = new Set(getKingQueenAssignments(session)
    .filter((assignment) => assignment.id !== excludeAssignmentId && ["proposed", "reserved", "failed"].includes(assignment.status))
    .map((assignment) => assignment.courtId));
  return getCourts(session).filter((court) => !court.match && !reserved.has(court.id));
}

/* Player ids reserved by queued games. Pass `excludeGameId` when computing
   eligibility for an edit so the edited game's own players stay selectable. */
export function getQueuedPlayerIds(
  session: Session | undefined,
  excludeGameId?: string,
): string[] {
  const ids = new Set<string>();
  for (const game of getQueuedGames(session)) {
    if (excludeGameId && game.id === excludeGameId) continue;
    for (const playerId of game.teamA) ids.add(playerId);
    for (const playerId of game.teamB) ids.add(playerId);
  }
  return [...ids];
}

export function isPlayerQueued(
  session: Session | undefined,
  playerId: string,
): boolean {
  return session ? getQueuedPlayerIds(session).includes(playerId) : false;
}

/* Waiting players are checked in, in the waiting list, and neither on a live
   court nor reserved for an upcoming queued game. */
export function getWaitingPlayerIds(session: Session | undefined): string[] {
  if (!session) return [];
  const playing = new Set(getPlayingPlayerIds(session));
  const queued = new Set(getQueuedPlayerIds(session));
  return session.waitingQueue.filter(
    (id) => !playing.has(id) && !queued.has(id),
  );
}

/* King & Queen has its own authoritative FIFO queue. Confirmed reservations
   and active matches are filtered defensively even if stored data is stale. */
export function getKingQueenWaitingPlayerIds(session: Session | undefined): string[] {
  if (!session) return [];
  const unavailable = new Set([...getPlayingPlayerIds(session), ...getQueuedPlayerIds(session)]);
  return (session.kingQueenWaitingQueue ?? []).filter((id) => !unavailable.has(id));
}

export function getKingQueenEligiblePlayerIds(session: Session | undefined): string[] {
  if (!session) return [];
  const waiting = new Set([...(session.waitingQueue ?? []), ...(session.kingQueenWaitingQueue ?? [])]);
  const unavailable = new Set([...getPlayingPlayerIds(session), ...getQueuedPlayerIds(session)]);
  const pending = new Set(getKingQueenAssignments(session)
    .filter((item) => ["proposed", "failed"].includes(item.status) && !item.queuedGameId)
    .flatMap((item) => item.selectedPlayerIds));
  return session.playerIds.filter((id) => !unavailable.has(id) && !pending.has(id) && (!waiting.has(id) || session.waitingQueue.includes(id)));
}

export type KingQueenTeamInput = {
  playerIds: [string, string];
  name?: string;
  courtId: string;
};

export type KingQueenTeamResult =
  | { ok: true; team: KingQueenTeam }
  | { ok: false; error: string };

function validateKingQueenTeamPlayers(active: Session, playerIds: string[], exceptTeamId?: string): string | undefined {
  if (playerIds.length !== 2 || !playerIds[0] || !playerIds[1] || playerIds[0] === playerIds[1]) return "Choose two different players for the team.";
  const eligible = new Set(getKingQueenTeamEligiblePlayerIds(active, exceptTeamId));
  if (playerIds.some((id) => !active.playerIds.includes(id))) return "Both players must be checked in for this session.";
  if (playerIds.some((id) => getPlayingPlayerIds(active).includes(id))) return "A player is currently in a live match.";
  if (playerIds.some((id) => getQueuedPlayerIds(active).includes(id))) return "A player is reserved in the normal Game Queue.";
  if (playerIds.some((id) => !eligible.has(id) && !(exceptTeamId && active.kingQueenTeams?.find((team) => team.id === exceptTeamId)?.playerIds.includes(id)))) return "A player already belongs to another King & Queen team.";
  return undefined;
}

export function registerKingQueenTeam(input: KingQueenTeamInput): KingQueenTeamResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!isKingQueenEnabled(active)) return { ok: false, error: "King & Queen of the Court is coming soon and is currently unavailable." };
  if (!getCourts(active).some((court) => court.id === input.courtId)) return { ok: false, error: "Choose a configured court." };
  const playerIds: [string, string] = [input.playerIds[0], input.playerIds[1]];
  const validationError = validateKingQueenTeamPlayers(active, playerIds);
  if (validationError) return { ok: false, error: validationError };
  const first = getPlayer(state, playerIds[0]);
  const second = getPlayer(state, playerIds[1]);
  if (!first || !second) return { ok: false, error: "Both players must be registered." };
  const name = input.name?.trim().slice(0, 60) || `${first.name} & ${second.name}`;
  const team: KingQueenTeam = { id: createId(), name, playerIds, createdAt: new Date().toISOString() };
  const rotations = getKingQueenRotations(active).map((rotation) => rotation.courtId === input.courtId
    ? { ...rotation, waitingTeamIds: [...rotation.waitingTeamIds, team.id] }
    : rotation);
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    playerIds: [...new Set([...session.playerIds, ...playerIds])],
    waitingQueue: session.waitingQueue.filter((id) => !playerIds.includes(id)),
    kingQueenTeams: [...(session.kingQueenTeams ?? []), team],
    kingQueenRotations: rotations,
    kingQueenVersion: 2,
  } : session) });
  return { ok: true, team };
}

export function editKingQueenTeam(teamId: string, input: KingQueenTeamInput): KingQueenTeamResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!isKingQueenEnabled(active)) return { ok: false, error: "King & Queen of the Court is coming soon and is currently unavailable." };
  const team = getKingQueenTeams(active).find((item) => item.id === teamId);
  const sourceCourtId = getKingQueenTeamCourt(active, teamId);
  if (!team || !sourceCourtId) return { ok: false, error: "Only a waiting team can be edited." };
  if (active.matches.some((match) => match.status === "live" && [match.kingQueenTeamAId, match.kingQueenTeamBId].includes(teamId))) return { ok: false, error: "Finish or resolve the live match before editing this team." };
  if (!getCourts(active).some((court) => court.id === input.courtId)) return { ok: false, error: "Choose a configured court." };
  const playerIds: [string, string] = [input.playerIds[0], input.playerIds[1]];
  const validationError = validateKingQueenTeamPlayers(active, playerIds, teamId);
  if (validationError) return { ok: false, error: validationError };
  const first = getPlayer(state, playerIds[0]);
  const second = getPlayer(state, playerIds[1]);
  if (!first || !second) return { ok: false, error: "Both players must be registered." };
  const updated: KingQueenTeam = { ...team, name: input.name?.trim().slice(0, 60) || `${first.name} & ${second.name}`, playerIds };
  const released = team.playerIds.filter((id) => !playerIds.includes(id));
  const rotations = getKingQueenRotations(active).map((rotation) => {
    if (rotation.courtId === sourceCourtId && input.courtId !== sourceCourtId) return { ...rotation, waitingTeamIds: rotation.waitingTeamIds.filter((id) => id !== teamId) };
    if (rotation.courtId === input.courtId && input.courtId !== sourceCourtId) return { ...rotation, waitingTeamIds: [...rotation.waitingTeamIds, teamId] };
    return rotation;
  });
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    waitingQueue: [...session.waitingQueue.filter((id) => !playerIds.includes(id)), ...released.filter((id) => !session.waitingQueue.includes(id))],
    kingQueenTeams: (session.kingQueenTeams ?? []).map((item) => item.id === teamId ? updated : item),
    kingQueenRotations: rotations,
    kingQueenVersion: 2,
  } : session) });
  return { ok: true, team: updated };
}

export function moveKingQueenTeam(teamId: string, direction: "up" | "down"): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const rotations = getKingQueenRotations(active);
  const rotation = rotations.find((item) => item.waitingTeamIds.includes(teamId));
  if (!rotation) return false;
  const index = rotation.waitingTeamIds.indexOf(teamId);
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= rotation.waitingTeamIds.length) return false;
  const waitingTeamIds = [...rotation.waitingTeamIds];
  [waitingTeamIds[index], waitingTeamIds[target]] = [waitingTeamIds[target]!, waitingTeamIds[index]!];
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    kingQueenRotations: rotations.map((item) => item.courtId === rotation.courtId ? { ...item, waitingTeamIds } : item),
  } : session) });
  return true;
}

export function removeKingQueenTeam(teamId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const team = getKingQueenTeams(active).find((item) => item.id === teamId);
  const rotation = getKingQueenRotations(active).find((item) => item.waitingTeamIds.includes(teamId));
  if (!team || !rotation || active.matches.some((match) => match.status === "live" && [match.kingQueenTeamAId, match.kingQueenTeamBId].includes(teamId))) return false;
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    waitingQueue: [...session.waitingQueue.filter((id) => !team.playerIds.includes(id)), ...team.playerIds.filter((id) => !session.waitingQueue.includes(id))],
    kingQueenTeams: (session.kingQueenTeams ?? []).map((item) => item.id === teamId ? { ...item, archivedAt: new Date().toISOString() } : item),
    kingQueenRotations: getKingQueenRotations(session).map((item) => item.courtId === rotation.courtId ? { ...item, waitingTeamIds: item.waitingTeamIds.filter((id) => id !== teamId) } : item),
  } : session) });
  return true;
}

export function removeKingQueenHolder(teamId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const team = getKingQueenTeams(active).find((item) => item.id === teamId);
  const rotation = getKingQueenRotations(active).find((item) => item.holderTeamId === teamId);
  if (!team || !rotation || getKingQueenActiveMatch(active, rotation.courtId)) return false;
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    waitingQueue: [...session.waitingQueue.filter((id) => !team.playerIds.includes(id)), ...team.playerIds.filter((id) => !session.waitingQueue.includes(id))],
    kingQueenTeams: (session.kingQueenTeams ?? []).map((item) => item.id === teamId ? { ...item, archivedAt: new Date().toISOString() } : item),
    kingQueenRotations: getKingQueenRotations(session).map((item) => item.courtId === rotation.courtId ? { ...item, holderTeamId: undefined } : item),
  } : session) });
  return true;
}

export type KingQueenStartResult =
  | { ok: true; kind: "holder"; team: KingQueenTeam; courtId: string }
  | { ok: true; kind: "match"; match: Match }
  | { ok: false; error: string };

export function startKingQueenTeam(teamId: string, courtId: string): KingQueenStartResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!isKingQueenEnabled(active)) return { ok: false, error: "King & Queen of the Court is coming soon and is currently unavailable." };
  const court = getCourts(active).find((item) => item.id === courtId);
  if (!court) return { ok: false, error: "This King & Queen court is no longer configured. Resolve the team assignment before continuing." };
  if (court.match) return { ok: false, error: `${court.name} already has a live match. Finish or resolve it first.` };
  const rotation = getKingQueenRotation(active, courtId);
  const team = getKingQueenTeams(active).find((item) => item.id === teamId);
  if (!rotation || !team || rotation.waitingTeamIds[0] !== teamId) return { ok: false, error: "Only the first waiting team for this court can start." };
  if (rotation.holderTeamId) {
    const holder = getKingQueenTeams(active).find((item) => item.id === rotation.holderTeamId);
    if (!holder) return { ok: false, error: "The court holder record is missing. Resolve the court before starting a challenger." };
    const playerIds = [...holder.playerIds, ...team.playerIds];
    if (new Set(playerIds).size !== 4) return { ok: false, error: "The holder and challenger share a player. Edit one waiting team first." };
    if (playerIds.some((id) => getPlayingPlayerIds(active).includes(id))) return { ok: false, error: "A holder or challenger player is already playing." };
    if (playerIds.some((id) => getQueuedPlayerIds(active).includes(id))) return { ok: false, error: "A holder or challenger player is reserved in the normal Game Queue." };
    const match: Match = {
      id: createId(), sessionId: active.id, courtId, teamA: [...holder.playerIds], teamB: [...team.playerIds],
      status: "live", startedAt: new Date().toISOString(), ranked: true,
      kingQueenTeamAId: holder.id, kingQueenTeamBId: team.id,
      kingQueenTeamANames: holder.name, kingQueenTeamBNames: team.name,
    };
    commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
      ...session,
      matches: [...session.matches, match],
      kingQueenRotations: getKingQueenRotations(session).map((item) => item.courtId === courtId ? { ...item, waitingTeamIds: item.waitingTeamIds.slice(1) } : item),
    } : session) });
    return { ok: true, kind: "match", match };
  }
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? {
    ...session,
    kingQueenRotations: getKingQueenRotations(session).map((item) => item.courtId === courtId ? { ...item, holderTeamId: teamId, waitingTeamIds: item.waitingTeamIds.slice(1) } : item),
  } : session) });
  return { ok: true, kind: "holder", team, courtId };
}

export function resolveKingQueenMatch(matchId: string): boolean {
  if (!isKingQueenEnabled(getActiveSession(getMutationSnapshot()))) return false;
  const match = findLiveMatch(matchId);
  if (!match?.kingQueenTeamAId || !match.kingQueenTeamBId) return false;
  return cancelGame(matchId);
}

/* Move an eligible checked-in player atomically between the independent
   queues. Players already in a pending proposal cannot be moved. */
export function addToKingQueenQueue(playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active) || !getKingQueenEligiblePlayerIds(active).includes(playerId)) return false;
  const fromMain = active.waitingQueue.includes(playerId);
  if (!fromMain && !active.playerIds.includes(playerId)) return false;
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? {
        ...session,
        waitingQueue: session.waitingQueue.filter((id) => id !== playerId),
        kingQueenWaitingQueue: [...(session.kingQueenWaitingQueue ?? []).filter((id) => id !== playerId), playerId],
        kingQueenQueueOrganizerManaged: true,
      }
    : session) });
  return true;
}

/* Returning a player from King & Queen always appends them to Main FIFO. The
   organizer-managed marker is committed with both queue edits so hydration
   cannot later infer enrollment from a proposal and re-add this player. */
export function removeFromKingQueenQueue(playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active) || !active.kingQueenWaitingQueue?.includes(playerId)) return false;
  if (getQueuedPlayerIds(active).includes(playerId) || getPlayingPlayerIds(active).includes(playerId)) return false;
  const affectedProposals = getKingQueenAssignments(active).filter((item) =>
    ["proposed", "failed"].includes(item.status)
    && !item.queuedGameId
    && item.selectedPlayerIds.includes(playerId),
  );
  const releasedToKingQueen = [...new Set(affectedProposals.flatMap((item) => item.selectedPlayerIds).filter((id) => id !== playerId))];
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? {
        ...session,
        kingQueenWaitingQueue: [...new Set([
          ...(session.kingQueenWaitingQueue ?? []).filter((id) => id !== playerId),
          ...releasedToKingQueen.filter((id) => !(session.kingQueenWaitingQueue ?? []).includes(id)),
        ])],
        waitingQueue: [...session.waitingQueue.filter((id) => id !== playerId && !releasedToKingQueen.includes(id)), playerId],
        kingQueenAssignments: getKingQueenAssignments(session).map((item) =>
          affectedProposals.some((affected) => affected.id === item.id)
            ? { ...item, status: "canceled" as const, error: undefined }
            : item,
        ),
        kingQueenQueueOrganizerManaged: true,
      }
    : session) });
  return true;
}

/* Cancel an unstarted King & Queen reservation to remove one selected player.
   Its three teammates retain their queue enrollment; the selected player moves
   to Main FIFO. The assignment stays in history as canceled. */
export function removeKingQueenReservedPlayer(gameId: string, playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const game = active.queuedGames.find((item) => item.id === gameId && !!item.kingQueenAssignmentId);
  const assignment = game?.kingQueenAssignmentId
    ? getKingQueenAssignments(active).find((item) => item.id === game.kingQueenAssignmentId)
    : undefined;
  if (!game || !assignment || assignment.queuedGameId !== game.id
    || !["reserved", "failed"].includes(assignment.status)
    || !assignment.selectedPlayerIds.includes(playerId)) return false;
  const returnedToKingQueen = assignment.selectedPlayerIds.filter((id) => id !== playerId);
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? {
        ...session,
        queuedGames: session.queuedGames.filter((item) => item.id !== game.id),
        waitingQueue: [...session.waitingQueue.filter((id) => !assignment.selectedPlayerIds.includes(id)), playerId],
        kingQueenWaitingQueue: [...new Set([
          ...(session.kingQueenWaitingQueue ?? []).filter((id) => !assignment.selectedPlayerIds.includes(id)),
          ...returnedToKingQueen,
        ])],
        kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignment.id
          ? { ...item, status: "canceled" as const, error: undefined }
          : item),
        kingQueenQueueOrganizerManaged: true,
      }
    : session) });
  return true;
}

/* An active King & Queen match is never changed by toggling the mode. If the
   organizer explicitly requests removal, this confirmed resolution voids the
   whole match through its existing history record and returns all four players
   to Main FIFO atomically. */
export function resolveKingQueenActivePlayerRemoval(matchId: string, playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const match = active.matches.find((item) => item.id === matchId && item.status === "live" && !!item.kingQueenAssignmentId);
  const assignment = match?.kingQueenAssignmentId
    ? getKingQueenAssignments(active).find((item) => item.id === match.kingQueenAssignmentId && item.status === "playing")
    : undefined;
  if (!match || !assignment || !assignment.selectedPlayerIds.includes(playerId)) return false;
  const returning = [...assignment.selectedPlayerIds];
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? {
        ...session,
        matches: session.matches.map((item) => item.id === match.id
          ? { ...item, status: "voided" as const, winner: undefined, completedAt: new Date().toISOString() }
          : item),
        waitingQueue: [...session.waitingQueue.filter((id) => !returning.includes(id)), ...returning],
        kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !returning.includes(id)),
        kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignment.id
          ? { ...item, status: "canceled" as const, error: undefined }
          : item),
      }
    : session) });
  return true;
}

export function moveInKingQueenQueue(playerId: string, direction: "up" | "down"): void {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return;
  const queue = [...(active.kingQueenWaitingQueue ?? [])];
  const index = queue.indexOf(playerId);
  if (index < 0) return;
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= queue.length) return;
  const pending = new Set(getKingQueenAssignments(active)
    .filter((item) => ["proposed", "failed"].includes(item.status) && !item.queuedGameId)
    .flatMap((item) => item.selectedPlayerIds));
  if (pending.has(queue[index]!) || pending.has(queue[target]!)) return;
  [queue[index], queue[target]] = [queue[target]!, queue[index]!];
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? { ...session, kingQueenWaitingQueue: queue, kingQueenQueueOrganizerManaged: true } : session) });
}

/* Single source of truth for "queue order": reorder any set of player ids so
   they follow the session's authoritative waiting queue. Ids absent from the
   queue (e.g. players reserved by another queued game while starting a live
   game) keep their incoming order and follow the queued players. Both the Add
   Game and Live-Courts dropdowns order their eligible players through this. */
export function orderPlayerIdsByWaitingQueue(
  session: Session | undefined,
  playerIds: string[],
): string[] {
  if (!session) return [...playerIds];
  const remaining = new Set(playerIds);
  const ordered: string[] = [];
  for (const id of session.waitingQueue) {
    if (remaining.delete(id)) ordered.push(id);
  }
  for (const id of playerIds) {
    if (remaining.delete(id)) ordered.push(id);
  }
  return ordered;
}

/* Players who may be booked into a queued game: checked in, not on a live
   court, and not already reserved by a different queued game. */
export function getQueueEligiblePlayerIds(
  session: Session | undefined,
  excludeGameId?: string,
): string[] {
  if (!session) return [];
  const playing = new Set(getPlayingPlayerIds(session));
  const reserved = new Set(getQueuedPlayerIds(session, excludeGameId));
  const pending = new Set(getPendingKingQueenPlayerIds(session));
  const kingQueenPlayers = new Set(getKingQueenTeamPlayerIds(session));
  return session.playerIds.filter(
    (id) => !playing.has(id) && !reserved.has(id) && !pending.has(id) && !kingQueenPlayers.has(id),
  );
}

/* Courts are derived from the session's court count plus which live match
   occupies each court — there is no stored court list to fall out of sync. */
export function getCourts(session: Session | undefined): CourtInfo[] {
  if (!session) return [];
  const liveByCourt = new Map<string, Match>();
  for (const match of getLiveMatches(session)) {
    liveByCourt.set(match.courtId, match);
  }
  return Array.from({ length: session.courtCount }, (_, index) => {
    const number = index + 1;
    const id = `court-${number}`;
    return { id, name: `Court ${number}`, number, match: liveByCourt.get(id) };
  });
}

/* ---- Actions ----------------------------------------------------------- */

export function startSession(input: NewSessionInput): Session | null {
  const state = getMutationSnapshot();
  /* One active session at a time (Prompt 7 §5): rather than silently ending
     the current session, a new one is rejected until the active session is
     explicitly ended. */
  if (getActiveSession(state)) return null;
  const name = input.name.trim();
  if (!name) return null;
  const now = new Date().toISOString();
  const session: Session = {
    id: createId(),
    name: name.slice(0, 60),
    format: "Doubles",
    courtCount: clampCourts(input.courtCount, 8),
    pikolScoreIntegrationEnabled: false,
    voiceMatchAnnouncerEnabled: false,
    voiceMatchAnnouncerVoice: "voice1",
    winnersVsLosersEnabled: false,
    socialMixerEnabled: false,
    lockInPartnersEnabled: false,
    lockInPartners: [],
    kingQueenEnabled: false,
    playerIds: [],
    waitingQueue: [],
    kingQueenWaitingQueue: [],
    kingQueenQueueOrganizerManaged: false,
    queueEnteredAt: {},
    createdAt: now,
    status: "active",
    matches: [],
    queuedGames: [],
    kingQueenAssignments: [],
  };
  commit({
    ...state,
    sessions: [...state.sessions, session],
    activeSessionId: session.id,
  });
  return session;
}

export type EndSessionResult =
  | { ok: true }
  | { ok: false; error: string };

/* Ending is a guarded transition (Prompt 7 §7): a live match or queued games
   block it, and past results are always preserved. Ending never deletes the
   session, its players or its match history. */
export function endActiveSession(): EndSessionResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) {
    return { ok: false, error: "There is no active session." };
  }
  if (!!active?.tournament) {
    return { ok: false, error: "Turn off Tournament Mode in Settings before ending this session." };
  }
  if (getLiveMatches(active).length > 0) {
    return {
      ok: false,
      error:
        "A match is currently in progress. Finish or cancel the live match first.",
    };
  }
  if (active.queuedGames.length > 0) {
    return {
      ok: false,
      error:
        "There are games waiting in the queue. Start or remove them before ending the session.",
    };
  }
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, status: "ended" as const }
        : session,
    ),
    activeSessionId: null,
  });
  return { ok: true };
}

/* The initial Pikol Score UI is session-scoped and only controls QR preview
   visibility. There is no connection state or authentication in this app. */
export function setPikolScoreIntegrationEnabled(enabled: boolean): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (active.pikolScoreIntegrationEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, pikolScoreIntegrationEnabled: enabled }
        : session,
    ),
  });
  return true;
}

export function setVoiceMatchAnnouncerEnabled(enabled: boolean): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!enabled) cancelVoiceAnnouncement();
  if (active.voiceMatchAnnouncerEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, voiceMatchAnnouncerEnabled: enabled }
        : session,
    ),
  });
  return true;
}

export function setVoiceMatchAnnouncerVoice(voice: VoiceAnnouncerVoice): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || (voice !== "voice1" && voice !== "voice2")) return false;
  if ((active.voiceMatchAnnouncerVoice ?? "voice1") === voice) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, voiceMatchAnnouncerVoice: voice }
        : session,
    ),
  });
  return true;
}

export function setWinnersVsLosersEnabled(enabled: boolean): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  if (active.winnersVsLosersEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, winnersVsLosersEnabled: enabled }
        : session,
    ),
  });
  return true;
}

export function setSocialMixerEnabled(enabled: boolean): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  if (active.socialMixerEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, socialMixerEnabled: enabled }
        : session,
    ),
  });
  return true;
}

export function setLockInPartnersEnabled(enabled: boolean): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  if (active.lockInPartnersEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, lockInPartnersEnabled: enabled }
      : session),
  });
  return true;
}

export type LockInPartnerResult = { ok: true } | { ok: false; error: string };
function validateLockInPartnerList(pairs: LockInPartner[], players: Player[]): LockInPartnerResult {
  const ids = new Set<string>();
  const validPlayers = new Set(players.map((player) => player.id));
  const pairIds = new Set<string>();
  for (const pair of pairs) {
    if (!pair.id || pairIds.has(pair.id)) return { ok: false, error: "Partnership IDs must be unique." };
    pairIds.add(pair.id);
    if (!validPlayers.has(pair.player1Id) || !validPlayers.has(pair.player2Id)) return { ok: false, error: "Choose registered players." };
    if (pair.player1Id === pair.player2Id) return { ok: false, error: "A player cannot partner with themselves." };
    if (ids.has(pair.player1Id) || ids.has(pair.player2Id)) return { ok: false, error: "A player can belong to only one partnership." };
    ids.add(pair.player1Id); ids.add(pair.player2Id);
  }
  return { ok: true };
}
export function createLockInPartner(player1Id: string, player2Id: string): LockInPartnerResult {
  const state = getMutationSnapshot(), active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!!active?.tournament) return { ok: false, error: "Regular Open Play partnerships are paused during Tournament Mode." };
  const pair: LockInPartner = { id: createId(), player1Id, player2Id, locked: true };
  const next = [...(active.lockInPartners ?? []), pair];
  const valid = validateLockInPartnerList(next, state.players); if (!valid.ok) return valid;
  commit({ ...state, sessions: state.sessions.map((s) => s.id === active.id ? { ...s, lockInPartners: next } : s) }); return { ok: true };
}
export function editLockInPartner(pairId: string, member: 1 | 2, playerId: string): LockInPartnerResult {
  const state = getMutationSnapshot(), active = getActiveSession(state); if (!active) return { ok: false, error: "There is no active session." };
  const current = (active.lockInPartners ?? []).find((pair) => pair.id === pairId);
  if (!!active?.tournament) return { ok: false, error: "Regular Open Play partnerships are paused during Tournament Mode." };
  if (!current) return { ok: false, error: "That partnership no longer exists." };
  if (current.locked) return { ok: false, error: "Unlock the partnership before changing either player." };
  const pairs = (active.lockInPartners ?? []).map((pair) => pair.id === pairId ? { ...pair, [member === 1 ? "player1Id" : "player2Id"]: playerId } : pair);
  const valid = validateLockInPartnerList(pairs, state.players); if (!valid.ok) return valid;
  commit({ ...state, sessions: state.sessions.map((s) => s.id === active.id ? { ...s, lockInPartners: pairs } : s) }); return { ok: true };
}
export function setLockInPartnerLocked(pairId: string, locked: boolean): boolean {
  const state = getMutationSnapshot(), active = getActiveSession(state); if (!active) return false;
  if (!!active?.tournament) return false;
  if (!(active.lockInPartners ?? []).some((pair) => pair.id === pairId)) return false;
  commit({ ...state, sessions: state.sessions.map((s) => s.id === active.id ? { ...s, lockInPartners: (s.lockInPartners ?? []).map((pair) => pair.id === pairId ? { ...pair, locked } : pair) } : s) }); return true;
}
export function removeLockInPartner(pairId: string): boolean {
  const state = getMutationSnapshot(), active = getActiveSession(state); if (!active || !(active.lockInPartners ?? []).some((pair) => pair.id === pairId)) return false;
  if (!!active?.tournament) return false;
  commit({ ...state, sessions: state.sessions.map((s) => s.id === active.id ? { ...s, lockInPartners: (s.lockInPartners ?? []).filter((pair) => pair.id !== pairId) } : s) }); return true;
}

export function validateLockedPartnerTeams(session: Session, teamA: string[], teamB: string[]): string | undefined {
  if (session.lockInPartnersEnabled !== true) return undefined;
  for (const pair of session.lockInPartners ?? []) {
    if (!pair.locked) continue;
    const a1 = teamA.includes(pair.player1Id), a2 = teamA.includes(pair.player2Id);
    const b1 = teamB.includes(pair.player1Id), b2 = teamB.includes(pair.player2Id);
    if ((a1 || b1 || a2 || b2) && !((a1 && a2) || (b1 && b2))) return "Locked partners must be selected together on the same team.";
  }
}

export function setKingQueenEnabled(enabled: boolean): boolean {
  if (!isKingQueenAvailable()) return !enabled;
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  if (active.kingQueenEnabled === enabled) return true;
  commit({
    ...state,
    sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, kingQueenEnabled: enabled }
      : session),
  });
  return true;
}

export function addPlayer(
  name: string,
  skillLevel: SkillLevel,
): Player | null {
  const trimmed = name.trim();
  if (!trimmed || !isSkillLevel(skillLevel)) return null;
  const state = getMutationSnapshot();
  if (!!getActiveSession(state)?.tournament) return null;
  /* Registry-wide backstop: even if a UI flow forgets to validate, a duplicate
     name can never be registered. */
  if (isPlayerNameTaken(state, trimmed)) return null;
  const player: Player = {
    id: createId(),
    name: trimmed.slice(0, 60),
    skillLevel,
    createdAt: new Date().toISOString(),
  };
  commit({ ...state, players: [...state.players, player] });
  return player;
}

export type UpdatePlayerResult =
  | { ok: true }
  | { ok: false; error: string };

export function updatePlayer(
  playerId: string,
  patch: { name?: string; skillLevel?: SkillLevel },
): UpdatePlayerResult {
  const state = getMutationSnapshot();
  if (patch.name === undefined && patch.skillLevel === undefined) {
    return { ok: true };
  }
  const name = patch.name?.trim();
  if (name !== undefined) {
    if (!name) return { ok: false, error: "Player name is required." };
    /* Allow the player to keep their own name; reject another player's. */
    if (isPlayerNameTaken(state, name, playerId)) {
      return { ok: false, error: duplicateNameError(name) };
    }
  }
  commit({
    ...state,
    players: state.players.map((player) =>
      player.id === playerId
        ? {
            ...player,
            name: name !== undefined ? name.slice(0, 60) : player.name,
            skillLevel:
              patch.skillLevel !== undefined
                ? (patch.skillLevel satisfies SkillLevel)
                : player.skillLevel,
          }
        : player,
    ),
  });
  return { ok: true };
}

export function canJoinOpenPlayQueue(session: Session | undefined, id: string): boolean {
  if (!session || session.tournament || session.waitingQueue.includes(id)) return false;
  if (session.kingQueenWaitingQueue?.includes(id) || session.kingQueenTeams?.some(team => !team.archivedAt && team.playerIds.includes(id))) return false;
  if (session.kingQueenAssignments?.some(a => ["reserved", "playing", "failed", "proposed"].includes(a.status) && a.selectedPlayerIds.includes(id))) return false;
  return ![...getLiveMatches(session), ...session.queuedGames].some(game => game.teamA.includes(id) || game.teamB.includes(id));
}

export function checkInPlayer(playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !!active?.tournament) return false;
  if (!canJoinOpenPlayQueue(active, playerId)) return false;
  if (!state.players.some((player) => player.id === playerId)) return false;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            playerIds: session.playerIds.includes(playerId) ? session.playerIds : [...session.playerIds, playerId],
            waitingQueue: isTournamentRegistrationActive(session) ? session.waitingQueue : [...session.waitingQueue, playerId],
          }
        : session,
    ),
  });
  return true;
}

export function removeFromQueue(playerId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!!active?.tournament) return false;
  if (!active || !active.waitingQueue.includes(playerId)) return false;
  if (isKingQueenPlayerPending(active, playerId)) return false;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            playerIds: session.playerIds.filter((id) => id !== playerId),
            waitingQueue: session.waitingQueue.filter((id) => id !== playerId),
          }
        : session,
    ),
  });
  return true;
}

export function moveInQueue(
  playerId: string,
  direction: "up" | "down",
): void {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!!active?.tournament) return;
  if (!active) return;
  const index = active.waitingQueue.indexOf(playerId);
  if (index < 0) return;
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= active.waitingQueue.length) return;
  if (isKingQueenPlayerPending(active, active.waitingQueue[index]!) || isKingQueenPlayerPending(active, active.waitingQueue[target]!)) return;
  const next = [...active.waitingQueue];
  const moving = next[index]!;
  next[index] = next[target]!;
  next[target] = moving;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, waitingQueue: next }
        : session,
    ),
  });
}

/* ---- Games -------------------------------------------------------------- */

export type StartGameInput = {
  courtId: string;
  teamA: string[];
  teamB: string[];
};

export type StartGameResult =
  | { ok: true; match: Match }
  | { ok: false; error: string };

export function startGame(input: StartGameInput): StartGameResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) {
    return { ok: false, error: "There is no active session." };
  }
  if (!!active?.tournament) return { ok: false, error: "Regular Open Play matchmaking is paused during Tournament Mode." };
  const teamA = [...new Set(input.teamA)];
  const teamB = [...new Set(input.teamB)];
  const picked = [...teamA, ...teamB];
  if (teamA.length !== 2 || teamB.length !== 2) {
    return { ok: false, error: "Each team needs exactly 2 players." };
  }
  if (picked.length !== 4 || new Set(picked).size !== 4) {
    return { ok: false, error: "Pick 4 different players — no doubles." };
  }
  const partnershipError = validateLockedPartnerTeams(active, teamA, teamB);
  if (partnershipError) return { ok: false, error: partnershipError };
  const court = getCourts(active).find((candidate) => candidate.id === input.courtId);
  if (!court) {
    return { ok: false, error: "That court does not exist." };
  }
  if (court.match) {
    return { ok: false, error: `${court.name} already has a live game.` };
  }
  const courtReservation = getKingQueenCourtAssignment(active, court.id);
  if (courtReservation && ["reserved", "failed"].includes(courtReservation.status)) {
    return { ok: false, error: `${court.name} is reserved for a King & Queen assignment.` };
  }
  const playing = getPlayingPlayerIds(active);
  const reserved = new Set(getQueuedPlayerIds(active));
  for (const playerId of picked) {
    if (!active.playerIds.includes(playerId)) {
      return {
        ok: false,
        error: "Every player must be checked in before playing.",
      };
    }
    if (playing.includes(playerId)) {
      return {
        ok: false,
        error: "One of the selected players is already on a court.",
      };
    }
    if (reserved.has(playerId)) {
      return {
        ok: false,
        error: "One of the selected players is already scheduled in another game.",
      };
    }
    if (isKingQueenPlayerPending(active, playerId)) {
      return { ok: false, error: "One of the selected players is held by a pending King & Queen proposal." };
    }
    if (getKingQueenTeamPlayerIds(active).includes(playerId)) {
      return { ok: false, error: "A player belongs to an active King & Queen team." };
    }
  }
  const match: Match = {
    id: createId(),
    sessionId: active.id,
    courtId: court.id,
    teamA,
    teamB,
    status: "live",
    startedAt: new Date().toISOString(),
    ranked: true,
  };
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            matches: [...session.matches, match],
            /* The four players move from the waiting queue to the court. */
            waitingQueue: session.waitingQueue.filter(
              (id) => !picked.includes(id),
            ),
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !picked.includes(id)),
          }
        : session,
    ),
  });
  return { ok: true, match };
}

/* ---- Game queue actions ------------------------------------------------- */

export type QueueGameInput = {
  teamA: string[];
  teamB: string[];
  ranked?: boolean;
  courtId?: string;
  kingQueenAssignmentId?: string;
};

export type QueueGameResult =
  | { ok: true; game: QueuedGame }
  | { ok: false; error: string };

/* Shared validation for add + edit. Pass `excludeGameId` when editing so the
   edited game's own four players are treated as available to itself (spec
   §24) while players reserved by any other queued game stay blocked. */
function validateQueuedTeams(
  active: Session,
  teamA: string[],
  teamB: string[],
  excludeGameId?: string,
  preserveGrandfathered = false,
): { ok: true; picked: string[] } | { ok: false; error: string } {
  if (!!active?.tournament) return { ok: false, error: "Regular Open Play matchmaking is paused during Tournament Mode." };
  const a = [...new Set(teamA)];
  const b = [...new Set(teamB)];
  const picked = [...a, ...b];
  if (a.length !== 2 || b.length !== 2) {
    return { ok: false, error: "Each team needs exactly 2 players." };
  }
  if (new Set(picked).size !== 4) {
    return { ok: false, error: "Pick 4 different players — no doubles." };
  }
  if (!preserveGrandfathered) {
    const partnershipError = validateLockedPartnerTeams(active, a, b);
    if (partnershipError) return { ok: false, error: partnershipError };
  }
  const playing = getPlayingPlayerIds(active);
  const reserved = new Set(getQueuedPlayerIds(active, excludeGameId));
  for (const playerId of picked) {
    if (!active.playerIds.includes(playerId)) {
      return {
        ok: false,
        error: "Every player must be checked in before they are queued.",
      };
    }
    if (playing.includes(playerId)) {
      return {
        ok: false,
        error: "One of the selected players is currently on a court.",
      };
    }
    if (reserved.has(playerId)) {
      return {
        ok: false,
        error: "One of the selected players is already scheduled in another game.",
      };
    }
    if (isKingQueenPlayerPending(active, playerId)) {
      return { ok: false, error: "One of the selected players is held by a pending King & Queen proposal." };
    }
    if (getKingQueenTeamPlayerIds(active).includes(playerId)) {
      return { ok: false, error: "A player belongs to an active King & Queen team." };
    }
  }
  return { ok: true, picked };
}

export function addQueuedGame(input: QueueGameInput): QueueGameResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  const validation = validateQueuedTeams(active, input.teamA, input.teamB);
  if (!validation.ok) return validation;
  const picked = validation.picked;
  const createdAt = new Date().toISOString();
  const game: QueuedGame = {
    id: createId(),
    sessionId: active.id,
    teamA: picked.slice(0, 2),
    teamB: picked.slice(2, 4),
    createdAt,
    queuePriorityAt: Object.fromEntries(picked.map((id) => [id, active.queueEnteredAt?.[id] ?? createdAt])),
    ranked: typeof input.ranked === "boolean" ? input.ranked : true,
    courtId: input.courtId,
    kingQueenAssignmentId: input.kingQueenAssignmentId,
  };
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            queuedGames: [...session.queuedGames, game],
            /* The four reserved players leave the waiting queue. */
            waitingQueue: session.waitingQueue.filter(
              (id) => !picked.includes(id),
            ),
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !picked.includes(id)),
          }
        : session,
    ),
  });
  return { ok: true, game };
}

export type RemoveQueuedPlayerResult = { ok: true } | { ok: false; error: string };

export function removeQueuedPlayerFromGame(gameId: string, playerId: string): RemoveQueuedPlayerResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!!active?.tournament) return { ok: false, error: "The Open Play Game Queue is paused during Tournament Mode." };
  const game = active.queuedGames.find((item) => item.id === gameId);
  if (!game || game.kingQueenAssignmentId) return { ok: false, error: "Only standard scheduled games can be repaired." };
  const assignedPlayers = gamePlayersForStore(game);
  if (assignedPlayers.length > 4 || new Set(assignedPlayers).size !== assignedPlayers.length) return { ok: false, error: "This scheduled game is not valid enough to edit safely." };
  if (!assignedPlayers.includes(playerId)) return { ok: false, error: "That player is no longer assigned to this game." };
  if (!active.playerIds.includes(playerId)) return { ok: false, error: "That player is no longer checked into the session." };
  if (getPlayingPlayerIds(active).includes(playerId)) return { ok: false, error: "That player is already in a live match." };
  if (active.lockInPartnersEnabled === true && (active.lockInPartners ?? []).some((pair) => pair.locked && (pair.player1Id === playerId || pair.player2Id === playerId))) {
    return { ok: false, error: "Unlock this player's locked partnership before removing them from a scheduled game." };
  }
  const incomplete = createIncompleteGame(game, playerId);
  if (!incomplete) return { ok: false, error: "This game or player cannot be changed safely." };
  const priorityAt = game.queuePriorityAt?.[playerId] ?? game.createdAt;
  let nextState: AppState = {
    ...state,
    sessions: state.sessions.map((session) => session.id === active.id ? {
      ...session,
      queuedGames: session.queuedGames.map((item) => item.id === gameId ? incomplete : item),
      waitingQueue: [...session.waitingQueue.filter((id) => id !== playerId), playerId],
      queueEnteredAt: { ...(session.queueEnteredAt ?? {}), [playerId]: priorityAt },
    } : session),
  };
  const repairPlan = buildAutoFixPlan(nextState, active.id);
  if (repairPlan?.unresolved.length) {
    const reasons = new Map(repairPlan.unresolved.map((item) => [item.gameId, item.reason]));
    nextState = {
      ...nextState,
      sessions: nextState.sessions.map((session) => session.id === active.id
        ? {
            ...session,
            queuedGames: session.queuedGames.map((item) => {
              const reason = reasons.get(item.id);
              return reason && item.repair
                ? { ...item, repair: { ...item.repair, status: "unresolved" as const, reason } }
                : item;
            }),
          }
        : session),
    };
  }
  commit(nextState);
  return { ok: true };
}

function gamePlayersForStore(game: QueuedGame): string[] {
  return [...game.teamA, ...game.teamB].filter(Boolean);
}

export function previewAutoFixQueue() {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  return active && !!!active?.tournament ? buildAutoFixPlan(state, active.id) : null;
}

export function applyAutoFixQueue(expectedToken: string): { ok: true; preview: ReturnType<typeof previewAutoFixQueue> } | { ok: false; error: string } {
  if (serverPersistence && (serverWriteBlocked || recoveredPendingIntent)) {
    return { ok: false, error: "Resolve the pending server save before applying queue repairs." };
  }
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!!active?.tournament) return { ok: false, error: "Auto Fix is paused during Tournament Mode." };
  const plan = buildAutoFixPlan(state, active.id);
  if (!plan) return { ok: false, error: "There is no active session." };
  if (plan.token !== expectedToken) return { ok: false, error: "The queue changed after preview. Review the updated repair plan." };
  if (!plan.hasChanges) return { ok: false, error: "No legal queue repair can be applied right now." };
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id ? plan.nextSession : session) });
  return { ok: true, preview: plan };
}

export type KingQueenProposalInput = {
  selectedPlayerIds: string[];
  teamA: string[];
  teamB: string[];
  courtId: string;
};

/* Persist a single proposal from the King & Queen FIFO queue. */
export function prepareKingQueenAssignment(input: KingQueenProposalInput): KingQueenAssignment | null {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active) || getKingQueenAssignments(active).some((item) => ["proposed", "failed"].includes(item.status) && !item.queuedGameId)) return null;
  const selected = input.selectedPlayerIds;
  if (selected.length !== 4 || new Set(selected).size !== 4) return null;
  const firstFour = getKingQueenWaitingPlayerIds(active).slice(0, 4);
  if (firstFour.length !== 4 || firstFour.some((id, index) => selected[index] !== id)) return null;
  const teamA = [...new Set(input.teamA)];
  const teamB = [...new Set(input.teamB)];
  if (teamA.length !== 2 || teamB.length !== 2 || new Set([...teamA, ...teamB]).size !== 4 || [...teamA, ...teamB].some((id) => !selected.includes(id))) return null;
  const court = getKingQueenAvailableCourts(active).find((item) => item.id === input.courtId);
  if (!court) return null;
  const assignment: KingQueenAssignment = {
    id: createId(), status: "proposed", queueSource: "king-queen", selectedPlayerIds: [...selected], teamA, teamB,
    courtId: court.id, createdAt: new Date().toISOString(),
  };
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? { ...session, kingQueenAssignments: [...getKingQueenAssignments(session), assignment] }
    : session) });
  return assignment;
}

export type KingQueenActionResult =
  | { ok: true; assignment: KingQueenAssignment; game?: QueuedGame }
  | { ok: false; error: string };

/* Admin confirmation atomically pins a session court, creates the existing
   Game Queue reservation, and removes those four players from the FIFO list. */
export function confirmKingQueenAssignment(assignmentId: string, courtId: string): KingQueenActionResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!isKingQueenEnabled(active)) return { ok: false, error: "King & Queen of the Court is coming soon and is currently unavailable." };
  const assignment = getKingQueenAssignments(active).find((item) => item.id === assignmentId);
  if (!assignment || !["proposed", "failed"].includes(assignment.status) || assignment.queuedGameId) {
    return { ok: false, error: "That proposal is no longer available to confirm." };
  }
  const court = getKingQueenAvailableCourts(active, assignment.id).find((item) => item.id === courtId);
  if (!court) {
    const error = "That court is no longer available. Choose another available court and retry.";
    commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignmentId ? { ...item, status: "failed", error } : item) }
      : session) });
    return { ok: false, error };
  }
  const waiting = new Set(assignment.queueSource === "main"
    ? getWaitingPlayerIds(active)
    : getKingQueenWaitingPlayerIds(active));
  if (assignment.selectedPlayerIds.some((id) => !waiting.has(id))) {
    const error = "One or more proposed players are no longer waiting. Dismiss this proposal to release it.";
    commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
      ? { ...session, kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignmentId ? { ...item, status: "failed", error } : item) }
      : session) });
    return { ok: false, error };
  }
  const game: QueuedGame = {
    id: createId(), sessionId: active.id, teamA: [...assignment.teamA], teamB: [...assignment.teamB],
    createdAt: new Date().toISOString(), ranked: true, courtId: court.id, kingQueenAssignmentId: assignment.id,
  };
  const reserved: KingQueenAssignment = { ...assignment, status: "reserved", courtId: court.id, queuedGameId: game.id, error: undefined };
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? {
        ...session,
        queuedGames: [...session.queuedGames, game],
        waitingQueue: assignment.queueSource === "main"
          ? session.waitingQueue.filter((id) => !assignment.selectedPlayerIds.includes(id))
          : session.waitingQueue,
        kingQueenWaitingQueue: assignment.queueSource === "main"
          ? (session.kingQueenWaitingQueue ?? [])
          : (session.kingQueenWaitingQueue ?? []).filter((id) => !assignment.selectedPlayerIds.includes(id)),
        kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignment.id ? reserved : item),
      }
    : session) });
  return { ok: true, assignment: reserved, game };
}

export function dismissKingQueenAssignment(assignmentId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return false;
  const assignment = getKingQueenAssignments(active).find((item) => item.id === assignmentId);
  if (!assignment || assignment.queuedGameId || !["proposed", "failed"].includes(assignment.status)) return false;
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? { ...session, kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === assignmentId
      ? { ...item, status: "canceled" as const, error: undefined }
      : item) }
    : session) });
  return true;
}

export function markKingQueenAssignmentFailed(queuedGameId: string, error: string): void {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active || !isKingQueenEnabled(active)) return;
  const game = active.queuedGames.find((item) => item.id === queuedGameId);
  if (!game?.kingQueenAssignmentId) return;
  commit({ ...state, sessions: state.sessions.map((session) => session.id === active.id
    ? { ...session, kingQueenAssignments: getKingQueenAssignments(session).map((item) => item.id === game.kingQueenAssignmentId ? { ...item, status: "failed", error } : item) }
    : session) });
}

export function editQueuedGame(
  gameId: string,
  input: QueueGameInput,
): QueueGameResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!!active?.tournament) return { ok: false, error: "The Open Play Game Queue is paused during Tournament Mode." };
  const existing = active.queuedGames.find((game) => game.id === gameId);
  if (!existing) {
    return { ok: false, error: "That queued game no longer exists." };
  }
  if (existing.kingQueenAssignmentId) {
    return { ok: false, error: "King and Queen teams are fixed. Remove the queued assignment to release its players." };
  }
  const sameTeams = (left: string[], right: string[]) => left.length === right.length && [...left].sort().every((id, index) => id === [...right].sort()[index]);
  const unchanged = (sameTeams(existing.teamA, input.teamA) && sameTeams(existing.teamB, input.teamB)) || (sameTeams(existing.teamA, input.teamB) && sameTeams(existing.teamB, input.teamA));
  const validation = validateQueuedTeams(active, input.teamA, input.teamB, gameId, unchanged);
  if (!validation.ok) return validation;
  const picked = validation.picked;
  const previous = [...existing.teamA, ...existing.teamB];
  const newlyReserved = picked.filter((id) => !previous.includes(id));
  const released = previous.filter((id) => !picked.includes(id));
  const editedAt = new Date().toISOString();
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            /* Update in place — the game keeps its id and queue position. */
            queuedGames: session.queuedGames.map((game) =>
              game.id === gameId
                ? {
                    ...game,
                    teamA: picked.slice(0, 2),
                    teamB: picked.slice(2, 4),
                    repair: undefined,
                    ranked: typeof input.ranked === "boolean" ? input.ranked : (existing?.ranked !== false),
                    queuePriorityAt: Object.fromEntries(picked.map((id) => [id, existing.queuePriorityAt?.[id] ?? active.queueEnteredAt?.[id] ?? existing.createdAt ?? editedAt])),
                  }
                : game,
            ),
            /* Newly reserved players leave the waiting queue while released
               players (swapped out of this game) return to its end. */
            waitingQueue: session.waitingQueue
              .filter((id) => !newlyReserved.includes(id))
              .concat(
                released.filter((id) => !session.waitingQueue.includes(id)),
              ),
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !newlyReserved.includes(id) && !released.includes(id)),
          }
        : session,
    ),
  });
  return { ok: true, game: { ...existing, teamA: picked.slice(0, 2), teamB: picked.slice(2, 4), repair: undefined } };
}

export function removeQueuedGame(gameId: string): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  const game = active.queuedGames.find((candidate) => candidate.id === gameId);
  if (!game) return false;
  if (game.kingQueenAssignmentId && !isKingQueenEnabled(active)) return false;
  const assignment = game.kingQueenAssignmentId
    ? getKingQueenAssignments(active).find((item) => item.id === game.kingQueenAssignmentId)
    : undefined;
  const freed = [...new Set(assignment ? [...assignment.selectedPlayerIds] : [...game.teamA, ...game.teamB])];
  const queueEnteredAt = game.repair
    ? { ...(active.queueEnteredAt ?? {}), ...Object.fromEntries(freed.map((id) => [id, game.queuePriorityAt?.[id] ?? game.createdAt])) }
    : active.queueEnteredAt;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            queuedGames: session.queuedGames.filter(
              (candidate) => candidate.id !== gameId,
            ),
            /* Removing a queued game frees its players for the waiting queue. */
            waitingQueue: [...session.waitingQueue.filter((id) => !freed.includes(id)), ...freed],
            ...(game.repair ? { queueEnteredAt } : {}),
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !freed.includes(id)),
            kingQueenAssignments: getKingQueenAssignments(session).map((assignment) =>
              assignment.id === game.kingQueenAssignmentId
                ? { ...assignment, status: "canceled" as const, error: undefined }
                : assignment,
            ),
          }
        : session,
    ),
  });
  return true;
}

export function moveQueuedGame(
  gameId: string,
  direction: "up" | "down",
): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  if (!!active?.tournament) return false;
  const index = active.queuedGames.findIndex((game) => game.id === gameId);
  if (index < 0) return false;
  if (!isKingQueenEnabled(active) && active.queuedGames[index]?.kingQueenAssignmentId) return false;
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= active.queuedGames.length) return false;
  const next = [...active.queuedGames];
  const moving = next[index]!;
  next[index] = next[target]!;
  next[target] = moving;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? { ...session, queuedGames: next }
        : session,
    ),
  });
  return true;
}

/* Promote a queued game to a live match on the chosen available court. The
   game leaves the queue and its players become Playing. */
export function startQueuedGame(
  gameId: string,
  courtId: string,
): StartGameResult {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return { ok: false, error: "There is no active session." };
  if (!!active?.tournament) return { ok: false, error: "Regular Open Play matchmaking is paused during Tournament Mode." };
  const game = active.queuedGames.find((candidate) => candidate.id === gameId);
  if (!game) return { ok: false, error: "That queued game no longer exists." };
  if (game.repair || game.teamA.length !== 2 || game.teamB.length !== 2 || new Set([...game.teamA, ...game.teamB]).size !== 4) {
    return { ok: false, error: "This scheduled game is incomplete. Use Auto Fix or remove it before starting." };
  }
  if (game.kingQueenAssignmentId && !isKingQueenEnabled(active)) {
    return { ok: false, error: "King & Queen of the Court is coming soon; this reservation is preserved." };
  }
  const court = getCourts(active).find((candidate) => candidate.id === courtId);
  if (!court) {
    return { ok: false, error: "That court does not exist." };
  }
  if (court.match) {
    return { ok: false, error: `${court.name} already has a live game.` };
  }
  if (!getKingQueenAvailableCourts(active, game.kingQueenAssignmentId).some((item) => item.id === court.id)) {
    return { ok: false, error: `${court.name} is reserved for another King & Queen assignment.` };
  }
  const picked = [...game.teamA, ...game.teamB];
  const playing = getPlayingPlayerIds(active);
  const reservedElsewhere = new Set(getQueuedPlayerIds(active, gameId));
  for (const playerId of picked) {
    if (!active.playerIds.includes(playerId)) {
      return { ok: false, error: "One of the scheduled players is no longer checked in." };
    }
    if (playing.includes(playerId)) {
      return {
        ok: false,
        error: "One of the scheduled players is already on a court.",
      };
    }
    if (reservedElsewhere.has(playerId)) {
      return { ok: false, error: "One of the scheduled players is reserved in another game." };
    }
  }
  const match: Match = {
    id: createId(),
    sessionId: active.id,
    courtId: court.id,
    teamA: [...game.teamA],
    teamB: [...game.teamB],
    status: "live",
    startedAt: new Date().toISOString(),
    ranked: game.ranked !== false,
    kingQueenAssignmentId: game.kingQueenAssignmentId,
  };
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            matches: [...session.matches, match],
            queuedGames: session.queuedGames.filter(
              (candidate) => candidate.id !== gameId,
            ),
            kingQueenAssignments: getKingQueenAssignments(session).map((assignment) =>
              assignment.id === game.kingQueenAssignmentId
                ? { ...assignment, status: "playing" as const, courtId: court.id, matchId: match.id, error: undefined }
                : assignment,
            ),
            waitingQueue: session.waitingQueue.filter(
              (id) => !picked.includes(id),
            ),
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !picked.includes(id)),
          }
        : session,
    ),
  });
  return { ok: true, match };
}

/* Shared by complete/cancel: finish a live match and return its players to
   the end of the waiting queue. Drops the returned players (they cannot
   still be riding in the queue after a live game, but the filter is cheap
   insurance against ever duplicating someone). */
function settleMatch(
  match: Match,
  patch: Partial<Pick<Match, "status" | "winner" | "finalScore">>,
): boolean {
  const state = getMutationSnapshot();
  const active = getActiveSession(state);
  if (!active) return false;
  const assignment = match.kingQueenAssignmentId
    ? getKingQueenAssignments(active).find((item) => item.id === match.kingQueenAssignmentId)
    : undefined;
  const isTeamRotation = !!match.kingQueenTeamAId && !!match.kingQueenTeamBId;
  const teamA = isTeamRotation ? active.kingQueenTeams?.find((item) => item.id === match.kingQueenTeamAId) : undefined;
  const teamB = isTeamRotation ? active.kingQueenTeams?.find((item) => item.id === match.kingQueenTeamBId) : undefined;
  const pausedTeamMatch = isTeamRotation && !isKingQueenEnabled(active);
  const returning = isTeamRotation
    ? []
    : [...new Set(assignment ? [...assignment.selectedPlayerIds] : [...match.teamA, ...match.teamB])];
  const rotations = getKingQueenRotations(active);
  const nextRotations = isTeamRotation
    ? rotations.map((rotation) => {
        if (rotation.courtId !== match.courtId) return rotation;
        if (pausedTeamMatch) return {
          ...rotation,
          holderTeamId: match.kingQueenTeamAId,
          waitingTeamIds: [match.kingQueenTeamBId!, ...rotation.waitingTeamIds.filter((id) => id !== match.kingQueenTeamAId && id !== match.kingQueenTeamBId)],
        };
        if (!teamA || !teamB) return rotation;
        if (patch.status === "completed" && patch.winner) {
          const winnerId = patch.winner === "A" ? match.kingQueenTeamAId! : match.kingQueenTeamBId!;
          const loserId = patch.winner === "A" ? match.kingQueenTeamBId! : match.kingQueenTeamAId!;
          return { ...rotation, holderTeamId: winnerId, waitingTeamIds: [...rotation.waitingTeamIds.filter((id) => id !== winnerId && id !== loserId), loserId] };
        }
        /* A voided match has no winner: keep the holder and put the challenger
           back at the head so the same matchup can be started again. */
        return { ...rotation, holderTeamId: match.kingQueenTeamAId, waitingTeamIds: [match.kingQueenTeamBId!, ...rotation.waitingTeamIds.filter((id) => id !== match.kingQueenTeamAId && id !== match.kingQueenTeamBId)] };
      })
    : rotations;
  commit({
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === active.id
        ? {
            ...session,
            matches: session.matches.map((candidate) =>
              candidate.id === match.id
                ? {
                    ...candidate,
                    ...patch,
                    status: patch.status ?? candidate.status,
                    winner: "winner" in patch ? patch.winner : candidate.winner,
                    completedAt: new Date().toISOString(),
                  }
                : candidate,
            ),
            waitingQueue: [...session.waitingQueue.filter((id) => !returning.includes(id)), ...returning],
            kingQueenWaitingQueue: (session.kingQueenWaitingQueue ?? []).filter((id) => !returning.includes(id)),
            kingQueenRotations: nextRotations,
            kingQueenTeams: session.kingQueenTeams,
            kingQueenAssignments: getKingQueenAssignments(session).map((assignment) =>
              assignment.id === match.kingQueenAssignmentId
                ? { ...assignment, status: patch.status === "completed" ? "completed" as const : "canceled" as const, error: undefined }
                : assignment,
            ),
          }
        : session,
    ),
  });
  return true;
}

function findLiveMatch(matchId: string): Match | undefined {
  const active = getActiveSession(getMutationSnapshot());
  if (!active) return undefined;
  return active.matches.find(
    (candidate) => candidate.id === matchId && candidate.status === "live",
  );
}

export function completeGame(matchId: string, winner: "A" | "B", finalScore?: [number,number]): boolean {
  const match = findLiveMatch(matchId);
  if (!match) return false;
  return settleMatch(match, { status: "completed", winner, finalScore });
}

export function cancelGame(matchId: string): boolean {
  const match = findLiveMatch(matchId);
  if (!match) return false;
  if (!isKingQueenAvailable() && (match.kingQueenAssignmentId || match.kingQueenTeamAId || match.kingQueenTeamBId)) return false;
  return settleMatch(match, { status: "voided", winner: undefined });
}

/* ---- Match-history actions ---------------------------------------------- */

export type MatchEditResult =
  | { ok: true; match: Match }
  | { ok: false; error: string };

/* Locate a stored match in ANY session (active or ended). Queued games are
   deliberately not matches, so a queued-game id can never resolve here. */
function findStoredMatch(
  state: AppState,
  matchId: string,
): { session: Session; match: Match } | undefined {
  for (const session of state.sessions) {
    const match = session.matches.find((candidate) => candidate.id === matchId);
    if (match) return { session, match };
  }
  return undefined;
}

/* Apply a status/winner patch to exactly one stored match and commit. The
   existing record is replaced in place — same id, same position in the
   session's history — so no duplicate result can ever be created. Times are
   untouched: correcting a result is not a re-completion. */
function updateStoredMatch(
  state: AppState,
  found: { session: Session; match: Match },
  patch: Partial<Pick<Match, "status" | "winner" | "finalScore">>,
): Match {
  const next: AppState = {
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === found.session.id
        ? {
            ...session,
            matches: session.matches.map((candidate) =>
              candidate.id === found.match.id
                ? { ...candidate, ...patch }
                : candidate,
            ),
          }
        : session,
    ),
  };
  commit(next);
  const updated = next.sessions.find(
    (session) => session.id === found.session.id,
  )!;
  return updated.matches.find((candidate) => candidate.id === found.match.id)!;
}

/* Change the declared winner of a completed match. Only the match's own
   winner/result state changes — never player records, games played, or the
   match list. The verdict flips through the derived ranking engine on the
   next render; nothing cached is blindly trusted. Safe to call once (or
   repeatedly with the same winner): setting the current winner again is a
   no-op success, not a rewrite. */
export function editMatchResult(
  matchId: string,
  winner: "A" | "B",
): MatchEditResult {
  if (winner !== "A" && winner !== "B") {
    return { ok: false, error: "Winner must be Team A or Team B." };
  }
  const state = getMutationSnapshot();
  const found = findStoredMatch(state, matchId);
  if (!found) {
    return { ok: false, error: "That match no longer exists." };
  }
  const { match } = found;
  if (match.status === "live") {
    return { ok: false, error: "A live match can't be edited — finish it first." };
  }
  if (match.status === "voided") {
    return { ok: false, error: "A voided match can't be edited." };
  }
  if (match.winner === winner) {
    return { ok: true, match };
  }
  const updated = updateStoredMatch(state, found, {
    finalScore: undefined,
    status: "completed",
    winner,
  });
  return { ok: true, match: updated };
}

/* Void a completed match as a historical correction. The record stays stored
   (never deleted, never replaced) but stops counting toward wins, losses,
   win rate, games played and every ranking/leaderboard total — because
   `lib/rankings.ts` only ever counts completed matches with a declared
   winner. Same-status call is rejected: an already-voided match cannot be
   resurrected through a re-void. */
export function voidMatch(matchId: string): MatchEditResult {
  const state = getMutationSnapshot();
  const found = findStoredMatch(state, matchId);
  if (!found) {
    return { ok: false, error: "That match no longer exists." };
  }
  const { match } = found;
  if (match.status === "live") {
    return {
      ok: false,
      error: "A live match can't be voided as a result — finish or cancel it first.",
    };
  }
  if (match.status === "voided") {
    return { ok: false, error: "That match is already voided." };
  }
  const updated = updateStoredMatch(state, found, {
    finalScore: undefined,
    status: "voided",
    winner: undefined,
  });
  return { ok: true, match: updated };
}
