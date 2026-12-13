const storage = new Map<string, string>();
const legacyPlayers = [
  { id: "legacy-a", name: "Legacy A", skillLevel: "novice", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "legacy-b", name: "Legacy B", skillLevel: "novice", createdAt: "2026-01-01T00:00:00.000Z" },
];
const legacySession = {
  id: "legacy-session", name: "Legacy", format: "Doubles", courtCount: 1,
  playerIds: ["legacy-a", "legacy-b"], waitingQueue: ["legacy-a", "legacy-b"],
  createdAt: "2026-01-01T00:00:00.000Z", status: "active", matches: [], queuedGames: [],
  lockInPartners: [{ id: "kept-pair", player1Id: "legacy-a", player2Id: "legacy-b", locked: true }],
};
storage.set("wq.players", JSON.stringify(legacyPlayers));
storage.set("wq.sessions", JSON.stringify([legacySession]));
storage.set("wq.activeSessionId", "legacy-session");
Object.defineProperty(globalThis, "window", { configurable: true, value: {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
  addEventListener: () => undefined,
} });
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
async function main() {
  const store = await import("@/app/wrenque/lib/store");
  const active = store.getActiveSession(store.getSnapshot());
  assert(active?.lockInPartnersEnabled === false, "legacy session missing the setting defaults Off");
  assert(active.lockInPartners?.[0]?.id === "kept-pair", "legacy partnership records remain intact");
  assert(store.setLockInPartnersEnabled(true), "legacy session setting can be enabled");
  assert(store.getActiveSession(store.getSnapshot())?.lockInPartners?.[0]?.id === "kept-pair", "enabling restores the saved partnership");
  const persisted = JSON.parse(storage.get("wq.sessions")!)[0];
  assert(persisted.lockInPartnersEnabled === true && persisted.lockInPartners[0].id === "kept-pair", "toggle and records persist in the same session record");
  console.log("PASS legacy default Off, partnership preservation, session-scoped toggle, and persistence");
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
