import { setKingQueenAvailabilityForTesting } from "@/app/wrenque/lib/feature-availability";

export {};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function run() {
  (process.env as Record<string, string | undefined>).NODE_ENV = "test";
  assert(setKingQueenAvailabilityForTesting(true), "test-only override enables legacy migration acceptance coverage");
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, addEventListener: () => undefined } });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

  const mainIds = ["legacy-main-1", "legacy-main-2"];
  const oldWaiting = ["legacy-kq-1", "legacy-kq-2", "legacy-kq-3", "legacy-kq-4"];
  const reservedIds = ["legacy-reserved-1", "legacy-reserved-2", "legacy-reserved-3", "legacy-reserved-4"];
  const liveIds = ["legacy-live-1", "legacy-live-2", "legacy-live-3", "legacy-live-4"];
  const ids = [...mainIds, ...oldWaiting, ...reservedIds, ...liveIds];
  values.set("wq.players", JSON.stringify(ids.map((id) => ({ id, name: id, skillLevel: "novice", createdAt: "2026-01-01T00:00:00.000Z" }))));
  values.set("wq.activeSessionId", "legacy-session");
  values.set("wq.sessions", JSON.stringify([{
    id: "legacy-session",
    name: "Legacy session",
    courtCount: 2,
    kingQueenEnabled: true,
    playerIds: ids,
    waitingQueue: mainIds,
    kingQueenWaitingQueue: oldWaiting,
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "active",
    matches: [{
      id: "legacy-live-match", sessionId: "legacy-session", courtId: "court-1",
      teamA: liveIds.slice(0, 2), teamB: liveIds.slice(2), status: "live", startedAt: "2026-01-01T00:00:00.000Z",
      kingQueenAssignmentId: "legacy-live-assignment",
    }],
    queuedGames: [{
      id: "legacy-reservation", sessionId: "legacy-session", teamA: reservedIds.slice(0, 2), teamB: reservedIds.slice(2),
      createdAt: "2026-01-01T00:00:00.000Z", courtId: "court-2", kingQueenAssignmentId: "legacy-reserved-assignment",
    }],
    kingQueenAssignments: [
      { id: "legacy-proposal", status: "proposed", selectedPlayerIds: oldWaiting, teamA: oldWaiting.slice(0, 2), teamB: oldWaiting.slice(2), courtId: "court-1", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "legacy-reserved-assignment", status: "reserved", selectedPlayerIds: reservedIds, teamA: reservedIds.slice(0, 2), teamB: reservedIds.slice(2), courtId: "court-2", queuedGameId: "legacy-reservation", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "legacy-live-assignment", status: "playing", selectedPlayerIds: liveIds, teamA: liveIds.slice(0, 2), teamB: liveIds.slice(2), courtId: "court-1", matchId: "legacy-live-match", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
  }]));

  const store = await import("@/app/wrenque/lib/store");
  const migrated = store.getActiveSession(store.getSnapshot())!;
  assert(migrated.kingQueenVersion === 2, "legacy session is marked as migrated to team rotations");
  assert(migrated.kingQueenWaitingQueue?.length === 0 && migrated.kingQueenTeams?.length === 0, "legacy player enrollments never become premade teams automatically");
  assert(migrated.waitingQueue.join(",") === [...mainIds, ...oldWaiting, ...reservedIds].join(","), "legacy waiting and unstarted reservation players return to Main in a recoverable order");
  assert(migrated.queuedGames.length === 0, "legacy King & Queen reservation is removed from normal Game Queue");
  assert(migrated.kingQueenAssignments?.find((item) => item.id === "legacy-proposal")?.status === "canceled", "old proposal history is retained as canceled");
  assert(migrated.kingQueenAssignments?.find((item) => item.id === "legacy-reserved-assignment")?.status === "canceled", "old reservation history is retained as canceled");
  assert(migrated.kingQueenAssignments?.find((item) => item.id === "legacy-live-assignment")?.status === "playing", "active legacy assignment remains available until its live match finishes");
  assert(migrated.matches.some((match) => match.id === "legacy-live-match" && match.status === "live"), "live legacy match is not interrupted");
  assert(migrated.legacyKingQueenSnapshot?.waitingPlayerIds.join(",") === oldWaiting.join(","), "migration keeps an explicit snapshot of old queue data for recovery");
  assert(!migrated.waitingQueue.some((id) => liveIds.includes(id)), "players in the live match are not also placed in Main");
  assert(migrated.kingQueenEnabled === true, "the existing ON/OFF setting is preserved without restoring enrollment");

  store.setKingQueenEnabled(false);
  store.setKingQueenEnabled(true);
  const persisted = JSON.parse(values.get("wq.sessions")!) as Array<Record<string, unknown>>;
  const saved = persisted[0]!;
  assert(saved.kingQueenVersion === 2 && Array.isArray(saved.kingQueenTeams) && (saved.kingQueenTeams as unknown[]).length === 0, "persisted OFF/ON state has no resurrected teams");
  assert(saved.legacyKingQueenSnapshot !== undefined, "persisted migration snapshot remains recoverable");
  console.log("PASS legacy proposal/reservation migration, live match preservation, archived source snapshot and empty ON queue");
}

void run();
