export {};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function run() {
  const values = new Map<string, string>();
  const listeners: Array<(event: { key: string | null }) => void> = [];
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, addEventListener: (name: string, listener: (event: { key: string | null }) => void) => { if (name === "storage") listeners.push(listener); } } });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

  const playerIds = Array.from({ length: 12 }, (_, index) => `pause-player-${index + 1}`);
  const regularIds = Array.from({ length: 4 }, (_, index) => `regular-player-${index + 1}`);
  const allPlayerIds = [...playerIds, ...regularIds];
  const team = (id: string, first: number): Record<string, unknown> => ({
    id,
    name: `Saved ${id}`,
    playerIds: [playerIds[first], playerIds[first + 1]],
    createdAt: "2026-11-01T00:00:00.000Z",
  });
  const savedTeams = [team("team-a", 0), team("team-b", 2), team("team-c", 4), team("team-d", 6)];
  const reservationAssignment = {
    id: "saved-reservation-assignment",
    status: "reserved",
    selectedPlayerIds: playerIds.slice(8, 12),
    teamA: playerIds.slice(8, 10),
    teamB: playerIds.slice(10, 12),
    courtId: "court-1",
    queuedGameId: "saved-reservation",
    createdAt: "2026-11-01T00:00:00.000Z",
  };
  const savedSession = {
    id: "paused-session",
    name: "Saved King & Queen session",
    format: "Doubles",
    courtCount: 2,
    kingQueenEnabled: true,
    kingQueenVersion: 2,
    playerIds: allPlayerIds,
    waitingQueue: regularIds,
    queueEnteredAt: {},
    createdAt: "2026-11-01T00:00:00.000Z",
    status: "active",
    matches: [{
      id: "saved-live-kq-match",
      sessionId: "paused-session",
      courtId: "court-2",
      teamA: playerIds.slice(4, 6),
      teamB: playerIds.slice(6, 8),
      status: "live",
      startedAt: "2026-11-01T00:00:00.000Z",
      ranked: true,
      kingQueenTeamAId: "team-c",
      kingQueenTeamBId: "team-d",
      kingQueenTeamANames: "Saved team-c",
      kingQueenTeamBNames: "Saved team-d",
    }],
    queuedGames: [{
      id: "saved-reservation",
      sessionId: "paused-session",
      teamA: playerIds.slice(8, 10),
      teamB: playerIds.slice(10, 12),
      createdAt: "2026-11-01T00:00:00.000Z",
      ranked: true,
      courtId: "court-1",
      kingQueenAssignmentId: "saved-reservation-assignment",
    }],
    kingQueenAssignments: [reservationAssignment],
    kingQueenTeams: savedTeams,
    kingQueenRotations: [
      { courtId: "court-1", holderTeamId: "team-a", waitingTeamIds: ["team-b"] },
      { courtId: "court-2", holderTeamId: "team-c", waitingTeamIds: [] },
    ],
  };
  const legacySession = {
    id: "legacy-paused-session",
    name: "Legacy saved session",
    format: "Doubles",
    courtCount: 1,
    kingQueenEnabled: true,
    playerIds: allPlayerIds,
    waitingQueue: regularIds,
    kingQueenWaitingQueue: playerIds.slice(0, 4),
    queueEnteredAt: {},
    createdAt: "2026-11-01T00:00:00.000Z",
    status: "ended",
    matches: [],
    queuedGames: [{
      id: "legacy-saved-reservation",
      sessionId: "legacy-paused-session",
      teamA: playerIds.slice(0, 2),
      teamB: playerIds.slice(2, 4),
      createdAt: "2026-11-01T00:00:00.000Z",
      ranked: true,
      courtId: "court-1",
      kingQueenAssignmentId: "legacy-saved-assignment",
    }],
    kingQueenAssignments: [{
      id: "legacy-saved-assignment",
      status: "reserved",
      selectedPlayerIds: playerIds.slice(0, 4),
      teamA: playerIds.slice(0, 2),
      teamB: playerIds.slice(2, 4),
      courtId: "court-1",
      queuedGameId: "legacy-saved-reservation",
      createdAt: "2026-11-01T00:00:00.000Z",
    }],
  };
  const rawSessions = [savedSession, legacySession];
  values.set("wq.players", JSON.stringify(allPlayerIds.map((id) => ({ id, name: id, skillLevel: "novice", createdAt: "2026-11-01T00:00:00.000Z" }))));
  values.set("wq.activeSessionId", "paused-session");
  const rawSessionsValue = JSON.stringify(rawSessions);
  values.set("wq.sessions", rawSessionsValue);

  const store = await import("@/app/wrenque/lib/store");
  const feature = await import("@/app/wrenque/lib/feature-availability");
  const current = () => store.getActiveSession(store.getSnapshot())!;
  const before = current();
  assert(!feature.KING_QUEEN_AVAILABLE, "presentation feature flag marks King & Queen unavailable");
  assert(before.kingQueenEnabled === true, "saved ON preference is read without being rewritten");
  assert(JSON.stringify(before.kingQueenTeams) === JSON.stringify(savedTeams), "saved teams remain intact");
  assert(JSON.stringify(before.kingQueenRotations) === JSON.stringify(savedSession.kingQueenRotations), "saved court rotations remain intact");
  assert(JSON.stringify(before.queuedGames) === JSON.stringify(savedSession.queuedGames), "saved reservation remains intact");
  const legacy = store.getSnapshot().sessions.find((session) => session.id === "legacy-paused-session")!;
  assert(legacy.kingQueenVersion === undefined, "legacy session data is not migrated while King & Queen is unavailable");
  assert(JSON.stringify(legacy.kingQueenWaitingQueue) === JSON.stringify(legacySession.kingQueenWaitingQueue), "legacy King & Queen queue remains intact");
  assert(legacy.kingQueenAssignments?.[0]?.status === "reserved" && legacy.queuedGames[0]?.id === "legacy-saved-reservation", "legacy reservation and assignment remain intact");
  assert(legacy.legacyKingQueenSnapshot === undefined, "pause does not create or rewrite legacy migration snapshots");
  assert(values.get("wq.sessions") === rawSessionsValue, "hydration does not rewrite stored sessions while the feature is paused");

  const kqPlayers = playerIds.slice(0, 8);
  const beforeSnapshot = JSON.stringify({
    teams: before.kingQueenTeams,
    rotations: before.kingQueenRotations,
    waiting: before.kingQueenWaitingQueue,
    assignments: before.kingQueenAssignments,
    reservations: before.queuedGames,
    mainQueue: before.waitingQueue,
  });
  assert(!store.setKingQueenEnabled(true), "store action cannot enable the unavailable mode");
  assert(!store.registerKingQueenTeam({ name: "Blocked", playerIds: [playerIds[0]!, playerIds[1]!], courtId: "court-1" }).ok, "registration is blocked");
  assert(!store.startKingQueenTeam("team-b", "court-1").ok, "direct match starts are blocked");
  assert(!store.editKingQueenTeam("team-b", { name: "Changed", playerIds: [playerIds[2]!, playerIds[3]!], courtId: "court-1" }).ok, "team edits are blocked");
  assert(!store.moveKingQueenTeam("team-b", "up"), "rotation reorder is blocked");
  assert(!store.removeKingQueenTeam("team-b"), "team removal is blocked");
  assert(!store.removeKingQueenHolder("team-a"), "holder resolution is blocked");
  assert(!store.cancelGame("saved-live-kq-match"), "a live King & Queen match cannot be canceled by the hidden feature controls");
  assert(!store.removeQueuedGame("saved-reservation"), "stored King & Queen reservation cannot be removed while unavailable");
  assert(!store.moveQueuedGame("saved-reservation", "down"), "stored King & Queen reservation cannot be reordered while unavailable");
  const blockedStart = store.startQueuedGame("saved-reservation", "court-1");
  assert(!blockedStart.ok, "stored King & Queen reservation cannot be started while unavailable");
  assert(store.prepareKingQueenAssignment({ selectedPlayerIds: kqPlayers.slice(0, 4), teamA: kqPlayers.slice(0, 2), teamB: kqPlayers.slice(2, 4), courtId: "court-1" }) === null, "legacy proposal creation is blocked");
  assert(!store.confirmKingQueenAssignment("missing", "court-1").ok, "legacy proposal confirmation is blocked");
  assert(JSON.stringify({ teams: current().kingQueenTeams, rotations: current().kingQueenRotations, waiting: current().kingQueenWaitingQueue, assignments: current().kingQueenAssignments, reservations: current().queuedGames, mainQueue: current().waitingQueue }) === beforeSnapshot, "blocked actions do not mutate saved King & Queen data");

  const duplicateGame = store.addQueuedGame({ teamA: [playerIds[0]!, playerIds[1]!], teamB: [playerIds[2]!, playerIds[3]!] });
  assert(!duplicateGame.ok, "players belonging to saved King & Queen teams remain protected from duplicate normal queue membership");
  const standardGame = store.addQueuedGame({ teamA: regularIds.slice(0, 2), teamB: regularIds.slice(2, 4) });
  assert(standardGame.ok, "normal Add Game remains available for Main Waiting Queue players");

  assert(store.completeGame("saved-live-kq-match", "A"), "an existing live King & Queen match can finish normally");
  assert(current().matches.find((match) => match.id === "saved-live-kq-match")?.status === "completed", "live match history is retained as completed");
  assert(JSON.stringify(current().kingQueenTeams) === JSON.stringify(savedTeams), "finishing an existing match does not delete team records");
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-1")?.waitingTeamIds.join(",") === "team-b", "idle court rotation remains unchanged");
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-2")?.holderTeamId === "team-c" && current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-2")?.waitingTeamIds.join(",") === "team-d", "live match completion restores its original holder and challenger without rotation");

  for (const listener of listeners) listener({ key: "wq.sessions" });
  await Promise.resolve();
  await Promise.resolve();
  assert(current().kingQueenEnabled === true, "rehydration preserves the old ON preference without making the mode available");
  assert(JSON.stringify(current().kingQueenTeams) === JSON.stringify(savedTeams), "rehydration preserves saved teams");
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-1")?.waitingTeamIds.join(",") === "team-b", "rehydration preserves idle court rotation");
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-2")?.waitingTeamIds.join(",") === "team-d", "rehydration preserves restored active-match assignment");
  assert(current().queuedGames.some((game) => game.id === "saved-reservation"), "rehydration preserves the saved reservation");

  console.log("PASS King & Queen presentation availability guard, saved data preservation, live match completion, legacy reservation block, and normal queue protection");
}

void run();
