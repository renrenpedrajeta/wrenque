import { setKingQueenAvailabilityForTesting } from "@/app/wrenque/lib/feature-availability";

export {};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function run() {
  (process.env as Record<string, string | undefined>).NODE_ENV = "test";
  assert(setKingQueenAvailabilityForTesting(true), "test-only override enables retained feature acceptance coverage");
  const values = new Map<string, string>();
  const storageListeners: Array<(event: { key: string | null }) => void> = [];
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, addEventListener: (name: string, listener: (event: { key: string | null }) => void) => { if (name === "storage") storageListeners.push(listener); } } });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

  const store = await import("@/app/wrenque/lib/store");
  const session = store.startSession({ name: "Team removal persistence", courtCount: 2 })!;
  assert(store.setKingQueenEnabled(true), "mode can be enabled");
  const players = Array.from({ length: 6 }, (_, index) => store.addPlayer(`Team Removal Player ${index + 1}`, "novice")!);
  for (const player of players) assert(store.checkInPlayer(player.id), "player checks in");
  const ids = players.map((player) => player.id);
  const first = store.registerKingQueenTeam({ name: "Removable pair", playerIds: [ids[0]!, ids[1]!], courtId: "court-1" });
  const second = store.registerKingQueenTeam({ name: "Next pair", playerIds: [ids[2]!, ids[3]!], courtId: "court-1" });
  assert(first.ok && second.ok, "admin explicitly registers premade teams");
  const current = () => store.getActiveSession(store.getSnapshot())!;
  assert(current().id === session.id, "test session remains active");
  assert(store.removeKingQueenTeam(first.team.id), "Remove action removes an eligible waiting team");
  assert(current().waitingQueue.slice(-2).join(",") === first.team.playerIds.join(","), "both removed players append to Main FIFO in their original pair order");
  assert(!store.getKingQueenTeams(current()).some((team) => team.id === first.team.id), "removed team is no longer actively enrolled");
  assert(store.getKingQueenNextChallenger(current(), "court-1")?.id === second.team.id, "the next team is automatically visible after removal");
  assert(!store.getQueueEligiblePlayerIds(current()).includes(ids[2]!), "remaining King & Queen members cannot leak into normal Game Queue");

  assert(storageListeners.length > 0, "store subscribes to external storage updates");
  for (const listener of storageListeners) listener({ key: "wq.sessions" });
  await Promise.resolve();
  await Promise.resolve();
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-1")?.waitingTeamIds.join(",") === second.team.id, "hydration preserves the remaining team and its order");
  assert(current().waitingQueue.slice(-2).join(",") === first.team.playerIds.join(","), "hydration keeps removed players in Main");

  const teamsBeforePause = JSON.stringify(current().kingQueenTeams);
  const rotationsBeforePause = JSON.stringify(current().kingQueenRotations);
  const mainBeforePause = JSON.stringify(current().waitingQueue);
  assert(store.setKingQueenEnabled(false), "mode can be turned off");
  assert(current().kingQueenEnabled === false, "OFF is persisted for the active session");
  assert(JSON.stringify(current().kingQueenTeams) === teamsBeforePause, "OFF preserves active team records");
  assert(JSON.stringify(current().kingQueenRotations) === rotationsBeforePause, "OFF preserves court holders and waiting order");
  assert(JSON.stringify(current().waitingQueue) === mainBeforePause, "OFF does not move King & Queen players into Main");
  const savedOff = JSON.parse(values.get("wq.sessions")!) as Array<Record<string, unknown>>;
  assert(savedOff[0]?.kingQueenEnabled === false, "OFF state is saved in local persistence");
  assert(store.setKingQueenEnabled(true), "mode can be turned on again");
  assert(JSON.stringify(current().kingQueenTeams) === teamsBeforePause, "ON restores the same active teams without duplicates");
  assert(JSON.stringify(current().kingQueenRotations) === rotationsBeforePause, "ON restores the saved rotation without duplicates");

  const reenrolled = store.registerKingQueenTeam({ name: "Explicit re-enrollment", playerIds: first.team.playerIds, courtId: "court-2" });
  assert(reenrolled.ok, "organizer can explicitly register a removed pair again");
  assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-2")?.waitingTeamIds[0] === reenrolled.team.id, "re-registration creates a new team identity at the chosen court tail");
  assert(!current().waitingQueue.some((id) => first.team.playerIds.includes(id)), "re-enrollment removes the pair from Main atomically");
  assert(new Set(current().waitingQueue).size === current().waitingQueue.length, "Main FIFO remains duplicate free");
  assert(current().kingQueenTeams?.filter((team) => !team.archivedAt).every((team) => !team.playerIds.some((id) => current().waitingQueue.includes(id))), "players cannot occupy Main and an active team together");

  console.log("PASS King & Queen team removal, Main FIFO return, OFF/ON, hydration, explicit re-enrollment and duplicate prevention");
}

void run();
