export {};

const tournamentStorage = new Map<string, string>();
let failAtomicJournalWrite = false;
const tournamentLegacySession = {
  id: "11111111-1111-4111-8111-111111111111", name: "Legacy", format: "Doubles", courtCount: 1,
  playerIds: [], waitingQueue: [], createdAt: "2026-01-01T00:00:00.000Z",
  status: "active", matches: [], queuedGames: [],
};
tournamentStorage.set("wq.players", JSON.stringify([]));
tournamentStorage.set("wq.sessions", JSON.stringify([tournamentLegacySession]));
tournamentStorage.set("wq.activeSessionId", tournamentLegacySession.id);
Object.defineProperty(globalThis, "window", { configurable: true, value: {
  localStorage: {
    getItem: (key: string) => tournamentStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failAtomicJournalWrite && key === "wq.atomicSnapshotJournal") throw new Error("simulated blocked storage");
      tournamentStorage.set(key, value);
    },
    removeItem: (key: string) => tournamentStorage.delete(key),
  },
  addEventListener: () => undefined,
} });
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

function tournamentAssert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`PASS: ${message}`);
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run() {
  const store = await import("@/app/wrenque/lib/store");
  tournamentAssert(!store.isTournamentRegistrationActive(store.getActiveSession(store.getSnapshot())), "legacy session without tournament data defaults Off");
  tournamentAssert(store.endActiveSession().ok, "empty legacy session can be ended without changing legacy behavior");

  const newSession = store.startSession({ name: "Tournament activation QA", courtCount: 1 });
  tournamentAssert(!!newSession && !newSession.tournament, "new sessions default Tournament Mode Off");
  const players = Array.from({ length: 8 }, (_, index) => store.addPlayer(`Tournament QA ${index + 1}`, "beginner"));
  tournamentAssert(players.every(Boolean), "disposable player profiles were created");
  for (const player of players) tournamentAssert(store.checkInPlayer(player!.id), `player ${player!.name} checked into the session`);

  const initial = store.getActiveSession(store.getSnapshot())!;
  const courtId = store.getCourts(initial)[0]!.id;
  const live = store.startGame({ courtId, teamA: [players[0]!.id, players[1]!.id], teamB: [players[2]!.id, players[3]!.id] });
  tournamentAssert(live.ok, "normal Open Play direct start remains available while Tournament Mode is Off");
  const beforeBlockedSwitch = JSON.stringify(store.getSnapshot());
  const liveCheck = store.checkTournamentActivation();
  tournamentAssert(!liveCheck.ok && liveCheck.reason === "live-matches" && liveCheck.courtNames?.includes("Court 1"), "activation is blocked and identifies an occupied court");
  tournamentAssert(JSON.stringify(store.getSnapshot()) === beforeBlockedSwitch, "blocked activation leaves state unchanged");
  tournamentAssert(store.completeGame(live.match.id, "A"), "existing live match can complete before activation");

  const completedBefore = store.getActiveSession(store.getSnapshot())!.matches.filter((match) => match.status === "completed").length;
  const queued = store.addQueuedGame({ teamA: [players[0]!.id, players[1]!.id], teamB: [players[2]!.id, players[3]!.id] });
  tournamentAssert(queued.ok, "normal Game Queue creation remains available while Tournament Mode is Off");
  const queuedState = store.getActiveSession(store.getSnapshot())!;
  tournamentAssert(queuedState.waitingQueue.length === 4 && queuedState.queuedGames.length === 1, "QA data has both waiting and scheduled players before the switch");

  const unsafeSnapshot = store.getSnapshot();
  store.enableServerOperationalPersistence({
    venueId: "11111111-1111-4111-8111-111111111111", venueName: "QA Venue", snapshot: unsafeSnapshot,
    version: 4, controllerGeneration: 1,
    write: async () => ({ ok: false as const, state: "conflict" as const, message: "simulated version conflict" }),
  });
  store.setVoiceMatchAnnouncerEnabled(true);
  await tick();
  tournamentAssert(store.getOperationalSyncStatus().state === "conflict", "test enters a conflicted server-persistence state");
  const beforeUnsafeSwitch = JSON.stringify(store.getSnapshot());
  const persistenceCheck = store.checkTournamentActivation();
  tournamentAssert(!persistenceCheck.ok && persistenceCheck.reason === "persistence", "activation is blocked when server persistence is conflicted");
  tournamentAssert(JSON.stringify(store.getSnapshot()) === beforeUnsafeSwitch, "unsafe persistence block preserves queues and session state");
  store.disableServerOperationalPersistence();

  const beforeUnavailableStorage = JSON.stringify(store.getSnapshot());
  failAtomicJournalWrite = true;
  const unavailableStorageResult = store.activateTournamentRegistration();
  failAtomicJournalWrite = false;
  tournamentAssert(!unavailableStorageResult.ok && unavailableStorageResult.reason === "persistence", "activation is rejected when no durable local journal can be written");
  tournamentAssert(JSON.stringify(store.getSnapshot()) === beforeUnavailableStorage, "failed local activation preserves the Open Play queues and mode in memory");
  tournamentAssert(!tournamentStorage.has("wq.atomicSnapshotJournal") && !store.isTournamentRegistrationActive(store.getActiveSession(store.getSnapshot())), "failed local activation leaves no recovery journal or partial Tournament state");

  const result = store.activateTournamentRegistration();
  tournamentAssert(result.ok, "confirmed store transition activates Tournament Registration");
  const active = store.getActiveSession(store.getSnapshot())!;
  tournamentAssert(store.isTournamentRegistrationActive(active), "Tournament Registration state is active");
  tournamentAssert(active.waitingQueue.length === 0 && active.queuedGames.length === 0, "Waiting Queue and Game Queue clear in the same state transition");
  tournamentAssert(store.getSnapshot().players.length === 8, "registered player profiles remain intact");
  tournamentAssert(active.matches.filter((match) => match.status === "completed").length === completedBefore, "completed match history remains intact");
  const storedSession = JSON.parse(tournamentStorage.get("wq.sessions")!)[1];
  tournamentAssert(storedSession.tournament?.schemaVersion === 2 && storedSession.tournament.lifecycle === "registration" && storedSession.tournament.teams.length === 0, "Tournament Registration state is persisted with an empty team roster");

  const unauthorizedStart = store.startGame({ courtId, teamA: [players[4]!.id, players[5]!.id], teamB: [players[6]!.id, players[7]!.id] });
  tournamentAssert(!unauthorizedStart.ok, "direct Open Play court starts are rejected while Tournament Mode is active");
  tournamentAssert(!store.addQueuedGame({ teamA: [players[4]!.id, players[5]!.id], teamB: [players[6]!.id, players[7]!.id] }).ok, "direct Open Play queue creation is rejected while Tournament Mode is active");
  tournamentAssert(store.previewAutoFixQueue() === null, "Auto Fix cannot propose Open Play changes while Tournament Mode is active");
  tournamentAssert(!store.setWinnersVsLosersEnabled(true) && !store.setLockInPartnersEnabled(true), "other Open Play matchmaking toggles cannot be enabled during Tournament Mode");
  tournamentAssert(!store.endActiveSession().ok, "session cannot be ended as an unsafe Tournament Mode exit");

  tournamentAssert(!store.addPlayer("Tournament QA 9", "beginner"), "individual player creation is blocked while Tournament Registration is active");
  tournamentAssert(!store.checkInPlayer(players[7]!.id), "individual check-in is blocked while Tournament Registration is active");
  tournamentAssert(store.getActiveSession(store.getSnapshot())!.waitingQueue.length === 0, "individual actions cannot repopulate the Open Play Waiting Queue");
  console.log("Tournament activation acceptance complete.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
