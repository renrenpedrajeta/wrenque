import {
  addPlayer,
  disableServerOperationalPersistence,
  enableServerOperationalPersistence,
  getOperationalSyncStatus,
  getSnapshot,
  setVoiceMatchAnnouncerEnabled,
  startSession,
  retryPendingOperationalSave,
  type AppState,
} from "@/app/wrenque/lib/store";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`PASS: ${message}`);
}

const venueId = "11111111-1111-4111-8111-111111111111";
const local = new Map<string, string>();
const localWrites: string[] = [];
Object.defineProperty(globalThis, "document", { configurable: true, value: { cookie: `wq-storage-scope=${venueId}` } });
Object.defineProperty(globalThis, "window", { configurable: true, value: {
  localStorage: {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => { localWrites.push(key); local.set(key, value); },
    removeItem: (key: string) => { localWrites.push(key); local.delete(key); },
  },
  addEventListener: () => undefined,
} });
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

const writeQueue: Array<{
  snapshot: AppState;
  expectedVersion: number;
  idempotencyKey: string;
  resolve: (result: { ok: true; version: number } | { ok: false; state: "offline"; message: string }) => void;
}> = [];
let calls = 0;
function write(snapshot: AppState, expectedVersion: number, idempotencyKey: string) {
  calls += 1;
  return new Promise<{ ok: true; version: number } | { ok: false; state: "offline"; message: string }>((resolve) => {
    writeQueue.push({ snapshot, expectedVersion, idempotencyKey, resolve });
  });
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run() {
  enableServerOperationalPersistence({ venueId, venueName: "QA Venue", snapshot: null, version: 0, controllerGeneration: 1, write });
  const session = startSession({ name: "Disposable QA", courtCount: 2 });
  assert(!!session, "session creation uses the server-backed store");
  const player = addPlayer("QA Player", "beginner");
  assert(!!player, "a subsequent synchronous mutation builds on the pending session snapshot");
  assert(calls === 1, "overlapping mutations are submitted serially");
  assert(getSnapshot().sessions.length === 0, "unacknowledged session is not presented as committed");
  assert(writeQueue[0]!.expectedVersion === 0 && writeQueue[0]!.snapshot.activeSessionId === session!.id, "first write carries server revision and full snapshot");
  const firstKey = writeQueue[0]!.idempotencyKey;
  assert(/^[0-9a-f-]{36}$/i.test(firstKey), "operation includes a stable UUID idempotency key");
  assert(localWrites.length >= 1 && localWrites.every((key) => key.includes("pendingOperationalIntent")), "server mode stores only non-authoritative pending intent locally");
  writeQueue[0]!.resolve({ ok: true, version: 1 });
  await tick();
  assert(Number(calls) === 2 && writeQueue[1]!.expectedVersion === 1, "next snapshot waits for acknowledgment and uses the next revision");
  writeQueue[1]!.resolve({ ok: true, version: 2 });
  await tick();
  assert(getSnapshot().players.some((item) => item.id === player!.id), "acknowledged state becomes visible in the store");
  assert(getOperationalSyncStatus().state === "saved" && getOperationalSyncStatus().version === 2, "saved status reflects server revision");
  assert(localWrites.every((key) => key.includes("pendingOperationalIntent")), "operational players/session keys are never written in server mode");

  const committedSnapshot = getSnapshot();
  const failureKeys: string[] = [];
  const failingWrite = (_snapshot: AppState, expectedVersion: number, idempotencyKey: string) => {
    failureKeys.push(idempotencyKey);
    return Promise.resolve({ ok: false as const, state: "offline" as const, message: `write at ${expectedVersion} failed` });
  };
  enableServerOperationalPersistence({ venueId, venueName: "QA Venue", snapshot: committedSnapshot, version: 2, controllerGeneration: 1, write: failingWrite });
  setVoiceMatchAnnouncerEnabled(true);
  await tick();
  assert(getOperationalSyncStatus().state === "offline", "rejected write is reported as offline and uncommitted");
  assert(getSnapshot().sessions[0]!.voiceMatchAnnouncerEnabled === false, "failed write does not replace the last acknowledged state");
  retryPendingOperationalSave();
  await tick();
  assert(failureKeys.length === 2 && failureKeys[0] === failureKeys[1], "manual retry reuses the original idempotency key");
  const beforeReloadCalls = calls;
  disableServerOperationalPersistence();
  enableServerOperationalPersistence({ venueId, venueName: "QA Venue", snapshot: committedSnapshot, version: 2, controllerGeneration: 2, write });
  await tick();
  assert(getOperationalSyncStatus().state === "review", "old-controller pending intent is retained for review after reload");
  assert(calls === beforeReloadCalls, "pending intent is not automatically replayed after reload or controller transfer");
  assert(localWrites.every((key) => key.includes("pendingOperationalIntent")), "no local operational data fallback occurred");
  disableServerOperationalPersistence();
  console.log("Operational store acceptance complete.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
