export {};

const storage = new Map<string, string>();
const snapshot = {
  players: [
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Journal Player A", skillLevel: "novice", createdAt: "2026-11-29T00:00:00.000Z" },
    { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Journal Player B", skillLevel: "advanced", createdAt: "2026-11-29T00:00:00.000Z" },
  ],
  sessions: [{
    id: "11111111-1111-4111-8111-111111111111", name: "Journal QA", format: "Doubles", courtCount: 2,
    playerIds: [], waitingQueue: [], createdAt: "2026-11-29T00:00:00.000Z", status: "active", matches: [], queuedGames: [],
    tournament: { schemaVersion: 2, lifecycle: "registration", nextTeamNumber: 2, teams: [{
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", teamNumber: 1, name: "Journal Team",
      playerIds: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"], createdAt: "2026-11-29T00:00:00.000Z",
    }] },
  }],
  activeSessionId: "11111111-1111-4111-8111-111111111111",
};
storage.set("wq.players", JSON.stringify([]));
storage.set("wq.sessions", JSON.stringify([]));
storage.set("wq.activeSessionId", "");
storage.set("wq.atomicSnapshotJournal", JSON.stringify(snapshot));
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
  const recovered = store.getSnapshot();
  const session = store.getActiveSession(recovered)!;
  assert(recovered.players.length === 2, "reload recovery restores both player profiles from the journal");
  assert(session.tournament?.schemaVersion === 2 && session.tournament.teams[0]?.id === "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "reload recovery restores the matching tournament team");
  assert(storage.get("wq.players")?.includes("Journal Player A") && storage.get("wq.sessions")?.includes("Journal Team"), "recovery completes both regular storage records");
  assert(!storage.has("wq.atomicSnapshotJournal"), "recovery clears the journal after both records are safely written");
  console.log("Tournament atomic storage acceptance complete.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
