/* ==========================================================================
   ACCEPTANCE SUITE — WrenQue Bug Fix Batch 1.

   Covers the store-level guarantees behind the four fixes that are not
   already exercised by the ranking/history suites:

     Fix 1  registry-wide, case-insensitive, trimmed unique player names,
            enforced by BOTH addPlayer and updatePlayer.
     Fix 3/4  the single Waiting-Queue ordering helper both dropdowns use.

   Ranking ties are covered in ranking.acceptance.ts. There is no DOM here:
   localStorage is absent under Node, so the in-memory committed state is what
   the selectors read.

   Run with `npm run test:fixes`.
   ========================================================================== */

import {
  addPlayer,
  getSnapshot,
  isPlayerNameTaken,
  orderPlayerIdsByWaitingQueue,
  startSession,
  endActiveSession,
  updatePlayer,
  type Session,
} from "@/app/wrenque/lib/store";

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

/* ---- Fix 1 — unique player names ----------------------------------------- */

check("Fix 1 — blank and whitespace-only names are rejected", () => {
  assert(addPlayer("", 3) === null, "empty name is rejected");
  assert(addPlayer("   ", 3) === null, "whitespace-only name is rejected");
});

check("Fix 1 — a new name is accepted and trimmed", () => {
  const alex = addPlayer("  Alex  ", 3);
  assert(alex !== null, "Alex is accepted");
  assert(alex!.name === "Alex", "surrounding whitespace is trimmed before saving");
});

check("Fix 1 — the same name is rejected regardless of case", () => {
  assert(addPlayer("alex", 5) === null, "'alex' collides with 'Alex'");
  assert(addPlayer("ALEX", 1) === null, "'ALEX' collides with 'Alex'");
  assert(addPlayer("Alex ", 2) === null, "trailing whitespace does not dodge the check");
  assert(addPlayer("Alex S", 3) !== null, "a genuinely different name is accepted");
  assert(addPlayer("alex s", 4) === null, "'alex s' now collides with 'Alex S'");
});

check("Fix 1 — skill level never affects name uniqueness", () => {
  assert(addPlayer("Mika", 1) !== null, "Mika at skill 1 is accepted");
  assert(addPlayer("Mika", 5) === null, "Mika at skill 5 is still a duplicate");
});

check("Fix 1 — uniqueness spans the whole registry, not just a session", () => {
  assert(addPlayer("Ren", 3) !== null, "Ren is added before any session");
  const session = startSession({ name: "Registry scope", courtCount: 2 });
  assert(session !== null, "session starts");
  assert(addPlayer("ren", 3) === null, "duplicate is blocked while a session is active");
  endActiveSession();
  assert(addPlayer("REN", 3) === null, "duplicate is still blocked after the session ends");
});

check("Fix 1 — isPlayerNameTaken ignores the edited player's own record", () => {
  const cara = addPlayer("Cara", 3);
  assert(cara !== null, "Cara is added");
  const state = getSnapshot();
  assert(isPlayerNameTaken(state, "cara", cara!.id) === false, "Cara may keep her own name");
  assert(isPlayerNameTaken(state, "Alex", cara!.id) === true, "another player's name is still taken");
});

check("Fix 1 — updatePlayer rejects another player's name but allows an own-name keep", () => {
  const cara = addPlayer("Cara M", 3);
  assert(cara !== null, "Cara M is added");

  assert(updatePlayer(cara!.id, { name: "Alex" }).ok === false, "renaming Cara M to Alex is rejected");
  assert(getSnapshot().players.find((p) => p.id === cara!.id)!.name === "Cara M", "rejected rename leaves the record untouched");

  assert(updatePlayer(cara!.id, { name: "cara m" }).ok === true, "keeping her own name (case change) is allowed");

  assert(updatePlayer(cara!.id, { name: "   " }).ok === false, "blank rename is rejected");
  assert(updatePlayer(cara!.id, { skillLevel: 5 }).ok === true, "skill-only edits are unaffected");
});

/* ---- Fix 3/4 — shared Waiting-Queue ordering ----------------------------- */

function sessionWithQueue(waitingQueue: string[]): Session {
  return {
    id: "s",
    name: "Queue order",
    format: "Doubles",
    courtCount: 3,
    playerIds: [...waitingQueue],
    waitingQueue,
    createdAt: "2026-10-01T00:00:00.000Z",
    status: "active",
    matches: [],
    queuedGames: [],
  };
}

check("Fix 3/4 — eligible players are returned in exact Waiting Queue order", () => {
  const session = sessionWithQueue(["c", "a", "d", "b"]);
  const ordered = orderPlayerIdsByWaitingQueue(session, ["a", "b", "c", "d"]);
  assert(ordered.join(",") === "c,a,d,b", `expected queue order, got ${ordered.join(",")}`);
});

check("Fix 3/4 — the helper is a subset filter, not a new sort", () => {
  const session = sessionWithQueue(["c", "a", "d", "b"]);
  const ordered = orderPlayerIdsByWaitingQueue(session, ["b", "d", "a"]);
  assert(ordered.join(",") === "a,d,b", `expected c to be filtered out, got ${ordered.join(",")}`);
});

check("Fix 3/4 — ids absent from the queue follow, keeping their incoming order", () => {
  /* Mirrors Start Game, whose eligible set can include players reserved by a
     queued game (they are not in the waiting queue). */
  const session = sessionWithQueue(["a", "b"]);
  const ordered = orderPlayerIdsByWaitingQueue(session, ["x", "a", "y", "b"]);
  assert(ordered.join(",") === "a,b,x,y", `expected queued players first, got ${ordered.join(",")}`);
});

check("Fix 3/4 — a missing session returns the input unchanged", () => {
  assert(orderPlayerIdsByWaitingQueue(undefined, ["a", "b"]).join(",") === "a,b");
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

console.log(`\n=== WrenQue bug-fix acceptance ===\nPassed ${cases.length - failures}/${cases.length}`);
if (failures > 0) process.exitCode = 1;
