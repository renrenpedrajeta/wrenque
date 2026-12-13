export {};

const storage = new Map<string, string>();
const playerIds = [
  "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
];
const session = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Tournament Server Activation QA",
  format: "Doubles",
  courtCount: 2,
  playerIds,
  waitingQueue: playerIds,
  queueEnteredAt: Object.fromEntries(playerIds.map((id) => [id, "2026-11-29T00:00:00.000Z"])),
  createdAt: "2026-11-29T00:00:00.000Z",
  status: "active",
  matches: [{ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", sessionId: "11111111-1111-4111-8111-111111111111", status: "completed" as const, teamA: [playerIds[0], playerIds[1]], teamB: [playerIds[2], playerIds[3]], winner: "A" as const, courtId: "court-1", startedAt: "2026-11-29T00:00:00.000Z", completedAt: "2026-11-29T00:10:00.000Z" }],
  queuedGames: [{ id: "ffffffff-ffff-4fff-8fff-ffffffffffff", teamA: [playerIds[0], playerIds[1]], teamB: [playerIds[2], playerIds[3]], createdAt: "2026-11-29T00:00:00.000Z" }],
};
storage.set("wq.players", JSON.stringify(playerIds.map((id, index) => ({ id, name: `Server QA ${index + 1}`, skillLevel: "novice", createdAt: "2026-11-29T00:00:00.000Z" }))));
storage.set("wq.sessions", JSON.stringify([session]));
storage.set("wq.activeSessionId", session.id);
Object.defineProperty(globalThis, "window", { configurable: true, value: {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
  addEventListener: () => undefined,
} });
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`PASS: ${message}`);
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run() {
  const store = await import("@/app/wrenque/lib/store");
  const writes: { operationType: string; expectedVersion: number; snapshot: unknown }[] = [];
  const initial = store.getSnapshot();
  store.enableServerOperationalPersistence({
    venueId: "99999999-9999-4999-8999-999999999999",
    venueName: "Tournament QA",
    snapshot: initial,
    version: 12,
    controllerGeneration: 4,
    write: async (snapshot, expectedVersion, _idempotencyKey, operationType) => {
      writes.push({ operationType, expectedVersion, snapshot });
      return { ok: true as const, version: expectedVersion + 1 };
    },
  });

  const result = store.activateTournamentRegistration();
  assert(result.ok, "server activation is accepted as a pending fenced write");
  assert(store.getOperationalSyncStatus().state === "saving", "server activation remains visibly pending until the server acknowledges it");
  await tick();
  assert(store.getOperationalSyncStatus().state === "saved", "server activation becomes saved after the write succeeds");
  assert(writes.length === 1 && writes[0]?.operationType === "tournament_mode_activation", "activation uses one distinguishable idempotent server operation");
  assert(writes[0]?.expectedVersion === 12, "activation is submitted against the current server snapshot version");
  const saved = writes[0]?.snapshot as typeof initial;
  const active = saved.sessions.find((row) => row.id === saved.activeSessionId)!;
  assert(store.isTournamentRegistrationActive(active), "the server snapshot enters Tournament Registration");
  assert(active.waitingQueue.length === 0 && active.queuedGames.length === 0, "the server snapshot clears both Open Play queues together");
  assert(active.matches.some((match) => match.status === "completed"), "the server snapshot retains completed match history");
  assert(saved.players.length === playerIds.length, "the server snapshot preserves all player profiles");
  assert(!store.deactivateTournamentRegistration("other-session").ok, "stale confirmation cannot exit a different session");
  assert(store.deactivateTournamentRegistration(active.id).ok, "registration can exit with zero teams");
  assert(store.isTournamentRegistrationActive(store.getActiveSession(store.getSnapshot())), "On remains authoritative until ack");
  assert(!store.deactivateTournamentRegistration(active.id).ok, "repeat submission is rejected");
  await tick();
  const restored = store.getActiveSession(store.getSnapshot())!;
  assert(!restored.tournament && writes[1]?.expectedVersion === 13, "exit is committed against the next server version");
  assert(JSON.stringify(active.matches) === JSON.stringify(restored.matches), "completed history preserved");
  assert(JSON.stringify(active.playerIds) === JSON.stringify(restored.playerIds), "existing session membership preserved");
  assert(store.checkInPlayer(playerIds[0]!), "idle session member can join the empty queue");
  await tick();
  assert(!store.checkInPlayer(playerIds[0]!), "double check-in rejected");
  store.disableServerOperationalPersistence();
  store.enableServerOperationalPersistence({
    venueId: "99999999-9999-4999-8999-999999999999", venueName: "QA", snapshot: saved,
    version: 15, controllerGeneration: 4,
    write: async () => ({ ok: false as const, state: "unauthorized" as const, message: "Controller transferred" }),
  });
  assert(store.deactivateTournamentRegistration(active.id).ok, "exit request submitted for server validation");
  await tick();
  assert(store.isTournamentRegistrationActive(store.getActiveSession(store.getSnapshot())), "controller rejection preserves the authoritative roster");
  assert(!store.deactivateTournamentRegistration(active.id).ok, "unsafe persistence blocks resubmission");
  console.log("Tournament server activation acceptance complete.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
