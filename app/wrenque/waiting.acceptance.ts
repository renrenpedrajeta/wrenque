/* ==========================================================================
   ACCEPTANCE SUITE — Waiting Queue times & player dropdown data.

   Covers the store-level guarantees behind the new Waiting Time column and the
   enriched Add-Game / Start-Game dropdowns:

     * `queueEnteredAt` is reconciled from `waitingQueue` on every commit, so it
       only ever holds a player's current, uninterrupted queue-entry time.
     * A reorder preserves a player's time; leaving the queue drops it; rejoining
       restarts it; starting a game clears the four who moved to a court.
     * The shared `waiting` helpers format the derived rows the UI renders.

   There is no DOM here: localStorage is absent under Node, so the in-memory
   committed state is what the selectors read.

   Run with `npm run test:waiting`.
   ========================================================================== */

import {
  addPlayer,
  checkInPlayer,
  endActiveSession,
  getActiveSession,
  getSnapshot,
  moveInQueue,
  removeFromQueue,
  startGame,
  startSession,
  type AppState,
  type Player,
  type Session,
} from "@/app/wrenque/lib/store";
import {
  buildPlayerOptions,
  formatWaitingTime,
  waitingMsFor,
} from "@/app/wrenque/lib/waiting";
import { skillLabel } from "@/app/wrenque/lib/skill";

type Case = { name: string; fn: () => void };

const cases: Case[] = [];
let failures = 0;

function check(name: string, fn: () => void) {
  cases.push({ name, fn });
}

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

/* Spin until the wall clock advances so a "fresh timestamp" test is not flaky
   on a fast machine that commits twice inside the same millisecond. */
function tick() {
  const start = Date.now();
  while (Date.now() === start) {
    /* busy-wait at most a millisecond */
  }
}

const iso = new Date().toISOString();

/* ---- Formatting helpers -------------------------------------------------- */

check("formatting — waiting time renders as MM:SS", () => {
  assert(formatWaitingTime(0) === "00:00", "zero is 00:00");
  assert(formatWaitingTime(9_000) === "00:09", "seconds pad");
  assert(formatWaitingTime(65_000) === "01:05", "one minute five seconds");
  assert(formatWaitingTime(3_930_000) === "65:30", "minutes grow past an hour");
  assert(formatWaitingTime(null) === "—", "an untimed player shows a dash");
});

check("formatting — skill renders as a named tier", () => {
  assert(skillLabel(1) === "Beginner", "skill 1");
  assert(skillLabel(5) === "Advanced", "skill 5");
});

check("waitingMsFor — reads the session timestamp, clamped and null-safe", () => {
  const now = Date.now();
  const session: Session = {
    id: "s",
    name: "S",
    format: "Doubles",
    courtCount: 2,
    playerIds: ["p1", "p2", "p3"],
    waitingQueue: ["p1", "p2", "p3"],
    queueEnteredAt: {
      p1: new Date(now - 65_000).toISOString(),
      p2: new Date(now + 60_000).toISOString(),
    },
    createdAt: iso,
    status: "active",
    matches: [],
    queuedGames: [],
  };
  assert(waitingMsFor(session, "p1", now) === 65_000, "elapsed time");
  assert(waitingMsFor(session, "p2", now) === 0, "a future stamp clamps to zero");
  assert(waitingMsFor(session, "p3", now) === null, "an unstamped player is untimed");
  assert(waitingMsFor(undefined, "p1", now) === null, "a missing session is safe");
});

/* ---- buildPlayerOptions -------------------------------------------------- */

check("buildPlayerOptions — derives ordered rows from the session", () => {
  const now = Date.now();
  const players: Player[] = [
    { id: "p1", name: "P One", skillLevel: 2, createdAt: iso },
    { id: "p2", name: "P Two", skillLevel: 4, createdAt: iso },
  ];
  const session: Session = {
    id: "s1",
    name: "S",
    format: "Doubles",
    courtCount: 2,
    playerIds: ["p1", "p2"],
    waitingQueue: ["p1", "p2"],
    queueEnteredAt: { p1: new Date(now - 65_000).toISOString() },
    createdAt: iso,
    status: "active",
    matches: [],
    queuedGames: [],
  };
  const state: AppState = { players, sessions: [session], activeSessionId: "s1" };

  const rows = buildPlayerOptions(state, session, players, now);
  assert(rows.length === 2, "one row per player");
  assert(rows[0]!.id === "p1" && rows[1]!.id === "p2", "caller order is preserved");
  assert(rows[0]!.skillLevel === 2 && rows[1]!.skillLevel === 4, "skill carried through");
  assert(rows[0]!.waitingMs === 65_000, "queued player is timed");
  assert(rows[1]!.waitingMs === null, "un-queued player is untimed");
  assert(rows[0]!.gamesPlayed === 0, "no games played yet");
});

/* ---- Store reconciliation ------------------------------------------------ */

check("store — queue timestamps track the waiting queue end to end", () => {
  assert(startSession({ name: "Timestamps", courtCount: 2 }) !== null, "session starts");

  const a = addPlayer("Wait A", 1);
  const b = addPlayer("Wait B", 2);
  const c = addPlayer("Wait C", 3);
  const d = addPlayer("Wait D", 4);
  const e = addPlayer("Wait E", 5);
  assert(a && b && c && d && e, "five players added");
  const all = [a!, b!, c!, d!, e!];
  for (const player of all) {
    assert(checkInPlayer(player.id), `${player.name} checked in`);
  }

  const active = () => getActiveSession(getSnapshot())!;

  /* 1. Every queued player is stamped the moment they join. */
  for (const player of all) {
    assert(
      waitingMsFor(active(), player.id, Date.now()) !== null,
      `${player.name} has a waiting time`,
    );
  }

  /* 2. A reorder must not reset anyone's timer (contrast with re-entry). */
  const before = { ...active().queueEnteredAt };
  moveInQueue(b!.id, "up");
  const afterMove = active();
  assert(afterMove.waitingQueue[0] === b!.id, "the move actually reordered the queue");
  for (const player of all) {
    assert(
      afterMove.queueEnteredAt?.[player.id] === before[player.id],
      `${player.name}'s wait is preserved across a reorder`,
    );
  }

  /* 3. Leaving the queue drops the timestamp. */
  assert(removeFromQueue(a!.id), "A removed from the queue");
  assert(
    active().queueEnteredAt?.[a!.id] === undefined,
    "a removed player loses their waiting time",
  );

  /* 4. Rejoining restarts the timer with a later stamp. */
  tick();
  assert(checkInPlayer(a!.id), "A checked back in");
  const reentered = active().queueEnteredAt?.[a!.id];
  assert(reentered !== undefined, "a re-queued player is stamped again");
  assert(reentered! > before[a!.id]!, "re-entry restarts the wait");

  /* 5. Starting a game clears the four who walked onto the court; anyone still
        waiting keeps their uninterrupted timer. */
  const [p1, p2, p3, p4] = active().waitingQueue;
  assert(p1 && p2 && p3 && p4, "at least four players are queued");
  const result = startGame({
    courtId: "court-1",
    teamA: [p1!, p2!],
    teamB: [p3!, p4!],
  });
  assert(result.ok === true, "the game starts");

  const settled = active();
  for (const id of [p1!, p2!, p3!, p4!]) {
    assert(!settled.waitingQueue.includes(id), "a started player leaves the queue");
    assert(
      settled.queueEnteredAt?.[id] === undefined,
      "a started player loses their waiting time",
    );
  }
  assert(
    settled.queueEnteredAt?.[a!.id] !== undefined,
    "a player still waiting keeps their time",
  );

  endActiveSession();
});

/* ---- Runner --------------------------------------------------------------- */

for (const test of cases) {
  try {
    test.fn();
    console.log(`PASS  ${test.name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${test.name}`);
    console.error(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log(
  `\n=== WrenQue waiting-queue acceptance ===\nPassed ${cases.length - failures}/${cases.length}`,
);
if (failures > 0) process.exitCode = 1;
