export {};

const storage = new Map<string, string>();
const playerRows = [
  ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Saved Alpha", "novice"],
  ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Saved Bravo", "advanced"],
  ["cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Saved Charlie", "high-novice"],
  ["dddddddd-dddd-4ddd-8ddd-dddddddddddd", "Saved Delta", "lower-intermediate"],
  ["eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", "Saved Echo", "beginner"],
] as const;
const legacySession = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Tournament Teams QA",
  format: "Doubles",
  courtCount: 3,
  playerIds: [playerRows[0][0]],
  waitingQueue: [],
  createdAt: "2026-11-29T00:00:00.000Z",
  status: "active",
  matches: [],
  queuedGames: [],
  tournament: { schemaVersion: 1, lifecycle: "registration" },
  lockInPartners: [{ id: "lock-in-independent", player1Id: playerRows[0][0], player2Id: playerRows[1][0], locked: true }],
};
storage.set("wq.players", JSON.stringify(playerRows.map(([id, name, skillLevel]) => ({ id, name, skillLevel, createdAt: "2026-11-29T00:00:00.000Z" }))));
storage.set("wq.sessions", JSON.stringify([legacySession]));
storage.set("wq.activeSessionId", legacySession.id);
Object.defineProperty(globalThis, "window", { configurable: true, value: {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
  addEventListener: () => undefined,
} });
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`FAIL: ${message}`);
  console.log(`PASS: ${message}`);
}

async function run() {
  const store = await import("@/app/wrenque/lib/store");
  const { filterTournamentTeamPlayers } = await import("@/app/wrenque/lib/tournament-team-picker");
  let snapshot = store.getSnapshot();
  let session = store.getActiveSession(snapshot)!;
  assert(store.isTournamentRegistrationActive(session), "Prompt 02A legacy registration remains active after hydration");
  assert(session.tournament?.schemaVersion === 2 && session.tournament.teams.length === 0, "legacy tournament state upgrades to an empty version 2 team roster");
  assert(session.playerIds.length === 1 && session.waitingQueue.length === 0, "Open Play check-in and queue state are not used to determine tournament eligibility");

  const savedOptions = filterTournamentTeamPlayers(snapshot.players, session.tournament.teams);
  assert(savedOptions.length === 5 && savedOptions.some((player) => player.id === playerRows[1][0]), "all saved venue players are selectable even when not checked into Open Play");
  const originalQueue = [...session.waitingQueue];
  const originalRoster = [...session.playerIds];
  const originalLockPairs = JSON.stringify(session.lockInPartners);

  const savedSaved = store.registerTournamentTeam({ name: "Fixed Pair", player1: { kind: "saved", playerId: playerRows[0][0] }, player2: { kind: "saved", playerId: playerRows[1][0] } });
  assert(savedSaved.ok && savedSaved.team.teamNumber === 1 && !!savedSaved.team.id, "Saved + Saved registers with stable ID and generated team number");
  snapshot = store.getSnapshot(); session = store.getActiveSession(snapshot)!;
  let available = filterTournamentTeamPlayers(snapshot.players, session.tournament!.teams);
  assert(!available.some((player) => player.id === playerRows[0][0] || player.id === playerRows[1][0]), "registered players are excluded from every other team selector");
  assert(filterTournamentTeamPlayers(snapshot.players, session.tournament!.teams, { selectedPlayerId: playerRows[0][0] }).some((player) => player.id === playerRows[0][0]), "the current selector retains its own selected player");
  assert(!filterTournamentTeamPlayers(snapshot.players, session.tournament!.teams, { otherSelectedPlayerId: playerRows[0][0] }).some((player) => player.id === playerRows[0][0]), "the opposite selector excludes the selected player");

  const savedNew = store.registerTournamentTeam({ player1: { kind: "saved", playerId: playerRows[2][0] }, player2: { kind: "new", name: "New Bravo", skillLevel: "advanced-intermediate" } });
  assert(savedNew.ok && savedNew.team.teamNumber === 2, "Saved + New registers and generates the next team number");
  const newSaved = store.registerTournamentTeam({ player1: { kind: "new", name: "New Charlie", skillLevel: "novice" }, player2: { kind: "saved", playerId: playerRows[3][0] } });
  assert(newSaved.ok && newSaved.team.teamNumber === 3, "New + Saved registers");
  const newNew = store.registerTournamentTeam({ player1: { kind: "new", name: "New Delta", skillLevel: "beginner" }, player2: { kind: "new", name: "New Echo", skillLevel: "lower-intermediate" } });
  assert(newNew.ok && newNew.team.teamNumber === 4, "New + New registers both player profiles atomically");

  const beforeInvalid = JSON.stringify(store.getSnapshot());
  assert(!store.registerTournamentTeam({ player1: { kind: "saved", playerId: playerRows[0][0] }, player2: { kind: "new", name: "Another Player", skillLevel: "novice" } }).ok, "a player already assigned to a team cannot be registered again");
  assert(!store.registerTournamentTeam({ player1: { kind: "saved", playerId: playerRows[4][0] }, player2: { kind: "saved", playerId: playerRows[4][0] } }).ok, "self-pairing and duplicate player IDs are rejected");
  assert(!store.registerTournamentTeam({ player1: { kind: "saved", playerId: playerRows[4][0] }, player2: { kind: "new", name: " ", skillLevel: "novice" } }).ok, "single-player/incomplete registration is rejected");
  assert(JSON.stringify(store.getSnapshot()) === beforeInvalid, "invalid registration leaves teams and profiles unchanged");

  const teamToEdit = store.getActiveSession(store.getSnapshot())!.tournament!.teams[0]!;
  const edited = store.editTournamentTeam(teamToEdit.id, { name: "Edited Pair", player1: { kind: "saved", playerId: playerRows[0][0] }, player2: { kind: "saved", playerId: playerRows[4][0] } });
  assert(edited.ok && edited.team.id === teamToEdit.id && edited.team.teamNumber === teamToEdit.teamNumber && edited.team.name === "Edited Pair", "team editing preserves team identity and number while replacing a player");
  const removedTeam = store.getActiveSession(store.getSnapshot())!.tournament!.teams.find((team) => team.teamNumber === 2)!;
  const releasedIds = [...removedTeam.playerIds];
  assert(store.removeTournamentTeam(removedTeam.id), "team removal succeeds during registration");
  snapshot = store.getSnapshot(); session = store.getActiveSession(snapshot)!;
  assert(releasedIds.every((id) => snapshot.players.some((player) => player.id === id)), "removing a team preserves both individual player profiles");
  available = filterTournamentTeamPlayers(snapshot.players, session.tournament!.teams);
  assert(releasedIds.every((id) => available.some((player) => player.id === id)), "removed team players are released for new teams");
  assert(JSON.stringify(session.waitingQueue) === JSON.stringify(originalQueue) && JSON.stringify(session.playerIds) === JSON.stringify(originalRoster), "team operations never add tournament players to Open Play check-in or Waiting Queue");
  assert(JSON.stringify(session.lockInPartners) === originalLockPairs, "tournament teams remain independent from Mode 12 Lock-in Partners");

  const persisted = JSON.parse(storage.get("wq.sessions")!)[0];
  assert(persisted.tournament.schemaVersion === 2 && persisted.tournament.teams.length === 3 && persisted.tournament.nextTeamNumber === 5, "versioned tournament teams and monotonic team counter persist to storage");
  assert(persisted.tournament.teams.every((team: { playerIds: string[] }) => team.playerIds.length === 2), "every persisted team contains exactly two player IDs");

  const beforeWriteFailure = JSON.stringify(store.getSnapshot());
  const localStorage = window.localStorage as unknown as { setItem: (key: string, value: string) => void };
  const originalSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (key, value) => {
    if (key.includes("atomicSnapshotJournal")) throw new Error("simulated storage quota failure");
    originalSetItem(key, value);
  };
  const failedAtomic = store.registerTournamentTeam({ player1: { kind: "new", name: "Uncommitted Alpha", skillLevel: "novice" }, player2: { kind: "new", name: "Uncommitted Bravo", skillLevel: "novice" } });
  localStorage.setItem = originalSetItem;
  assert(!failedAtomic.ok && JSON.stringify(store.getSnapshot()) === beforeWriteFailure, "failure to write the atomic journal creates no partial profiles or team");

  localStorage.setItem = (key, value) => {
    if (key === "wq.sessions") throw new Error("simulated interruption while writing session key");
    originalSetItem(key, value);
  };
  const interrupted = store.registerTournamentTeam({ player1: { kind: "new", name: "Journal Alpha", skillLevel: "novice" }, player2: { kind: "new", name: "Journal Bravo", skillLevel: "novice" } });
  localStorage.setItem = originalSetItem;
  assert(interrupted.ok && !!storage.get("wq.atomicSnapshotJournal"), "an interrupted multi-key write retains its complete recovery journal");
  const journal = JSON.parse(storage.get("wq.atomicSnapshotJournal")!);
  assert(journal.players.some((player: { id: string }) => player.id === interrupted.team.playerIds[0]) && journal.sessions[0].tournament.teams.some((row: { id: string }) => row.id === interrupted.team.id), "recovery journal contains the new profiles and their team in one snapshot");
  console.log("Tournament team registration acceptance complete.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
