/* ==========================================================================
   ACCEPTANCE SUITE — WrenQue Prompt 6A, match-history foundation.

   Exercises the REAL store actions end-to-end in a linear user session:
   session start → check-in → queue/live/cancel → start/complete → edit
   result → void, then a set of finished games used to prove that editing and
   voiding flow through the existing derived ranking engine (no cached stats
   anywhere). localStorage is absent under Node, which is fine: `persist`
   silently degrades and the in-memory committed state is what the selectors
   read.

   Run with `npm run test:history`.
   ========================================================================== */

import {
  addPlayer,
  addQueuedGame,
  checkInPlayer,
  completeGame,
  editMatchResult,
  endActiveSession,
  getSnapshot,
  removeQueuedGame,
  startGame,
  startSession,
  voidMatch,
  type AppState,
  type Match,
  type Session,
} from "@/app/wrenque/lib/store";
import {
  getAllTimeRankings,
  getPlayerAllTimeStats,
  getPlayerStats,
  getSessionLeaderboard,
  getSessionRankings,
  type RankedPlayer,
} from "@/app/wrenque/lib/rankings";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";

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

/* ---- Live state shared across the session-shaped cases -------------------- */

let sid = "";
const idOf: Record<string, string> = {};
let M = ""; // the one editable/voidable match
let G1 = "";
let G4 = "";

function pid(name: string): string {
  const id = idOf[name];
  assert(id, `missing player id for ${name}`);
  return id;
}
function live(): AppState {
  return getSnapshot();
}
function sessionOf(): Session {
  const session = live().sessions.find((candidate) => candidate.id === sid);
  assert(session, "expected session still stored");
  return session!;
}
function matchById(matchId: string): Match {
  const found = sessionOf().matches.find((candidate) => candidate.id === matchId);
  assert(found, `expected match ${matchId} to be stored`);
  return found!;
}
function statsOf(playerId: string) {
  return getPlayerStats(live(), sid, playerId);
}
function wl(row: RankedPlayer | undefined, context: string): string {
  assert(row, context);
  return `${row!.wins}–${row!.losses}`;
}
function rankOf(rows: RankedPlayer[], playerName: string): number {
  const row = rows.find((candidate) => candidate.name === playerName);
  assert(row, `missing ranked player ${playerName}`);
  return row!.rank;
}
function lb(): RankedPlayer[] {
  return getSessionLeaderboard(live(), sid);
}

/* ==========================================================================
   SETUP — one active session, eight checked-in players.
   ========================================================================== */

check("setup: session + eight checked-in players", () => {
  const created = startSession({ name: "P6 QA session", courtCount: 3 });
  assert(created, "session starts");
  sid = created!.id;
  for (const name of [
    "P1",
    "P2",
    "P3",
    "P4",
    "P5",
    "P6",
    "P7",
    "P8",
  ]) {
    const player = addPlayer(name, 3);
    assert(player, `add player ${name}`);
    idOf[name] = player!.id;
    assert(checkInPlayer(player!.id), `check in ${name}`);
  }
  assert(sessionOf().matches.length === 0, "no matches yet");
});

/* ==========================================================================
   Test 9 — live match cannot be edited or voided as a result.
   ========================================================================== */

check("Test 9 — live match rejects result edits and voids", () => {
  const started = startGame({
    courtId: "court-1",
    teamA: [pid("P3"), pid("P4")],
    teamB: [pid("P5"), pid("P6")],
  });
  assert(started.ok === true, "live match starts");
  M = started.match.id;

  assert(editMatchResult(M, "A").ok === false, "edit on a live match is rejected");
  assert(voidMatch(M).ok === false, "void on a live match is rejected");

  const stored = matchById(M);
  assert(stored.status === "live", "match is still live");
  assert(stored.winner === undefined, "live match has no declared winner");
  assert(sessionOf().matches.length === 1, "no match was created or duplicated");
});

/* ==========================================================================
   Test 10 — queued match cannot be edited or voided.
   ========================================================================== */

check("Test 10 — queued game rejects result edits and voids", () => {
  const queued = addQueuedGame({
    teamA: [pid("P7"), pid("P8")],
    teamB: [pid("P1"), pid("P2")],
  });
  assert(queued.ok === true, "game is queued");

  assert(editMatchResult(queued.game.id, "A").ok === false, "queued game cannot be edited as a result");
  assert(voidMatch(queued.game.id).ok === false, "queued game cannot be voided as history");

  assert(removeQueuedGame(queued.game.id) === true, "queued game removed again");
  assert(sessionOf().queuedGames.length === 0, "no queued games left");
});

/* ==========================================================================
   Test 1 — a completed match appears as stored historical data.
   ========================================================================== */

check("Test 1 — completed match is stored as history", () => {
  assert(completeGame(M, "A") === true, "live match completes with Team A");
  const stored = matchById(M);
  assert(stored.status === "completed", "record status is completed");
  assert(stored.winner === "A", "declared winner is Team A");
  assert(stored.sessionId === sid, "match belongs to the correct session");
  assert(stored.courtId === "court-1", "court is recorded");
  assert(stored.teamA.length === 2 && stored.teamB.length === 2, "both teams recorded");
  assert(!!stored.startedAt && !!stored.completedAt, "timestamps are recorded");
  assert(stored.completedAt! >= stored.startedAt, "completion follows start");
});

/* ==========================================================================
   Test 2 — Team A result: winners +1, losers −1.
   ========================================================================== */

check("Test 2 — Team A result: P3/P4 win, P5/P6 lose", () => {
  assert(statsOf(pid("P3")).wins === 1 && statsOf(pid("P3")).losses === 0, "P3 is 1–0");
  assert(statsOf(pid("P4")).wins === 1 && statsOf(pid("P4")).losses === 0, "P4 is 1–0");
  assert(statsOf(pid("P5")).losses === 1 && statsOf(pid("P5")).wins === 0, "P5 is 0–1");
  assert(statsOf(pid("P6")).losses === 1 && statsOf(pid("P6")).wins === 0, "P6 is 0–1");
});

/* ==========================================================================
   Test 3 — editing the winner flips the result without creating a duplicate.
   ========================================================================== */

check("Test 3 — editing the winner to Team B flips every participant", () => {
  const completedBefore = matchById(M).completedAt;

  const result = editMatchResult(M, "B");
  assert(result.ok === true, "edit to Team B is accepted");

  const stored = matchById(M);
  assert(stored.status === "completed", "still a completed match");
  assert(stored.winner === "B", "winner is now Team B");
  assert(sessionOf().matches.length === 1, "no duplicate match was created");
  assert(stored.completedAt === completedBefore, "completion time is untouched by a correction");

  assert(statsOf(pid("P3")).losses === 1 && statsOf(pid("P3")).wins === 0, "P3 is now 0–1");
  assert(statsOf(pid("P4")).losses === 1 && statsOf(pid("P4")).wins === 0, "P4 is now 0–1");
  assert(statsOf(pid("P5")).wins === 1 && statsOf(pid("P5")).losses === 0, "P5 is now 1–0");
  assert(statsOf(pid("P6")).wins === 1 && statsOf(pid("P6")).losses === 0, "P6 is now 1–0");
});

/* ==========================================================================
   Test 4 — games played stays one after a winner edit.
   ========================================================================== */

check("Test 4 — games played remains 1 for every participant after the edit", () => {
  for (const name of ["P3", "P4", "P5", "P6"]) {
    assert(
      getGamesPlayedForPlayer(live(), sid, pid(name)) === 1,
      `${name} has played exactly 1 completed game`,
    );
  }
});

/* ==========================================================================
   Test 8 — invalid winners and missing matches fail safely.
   ========================================================================== */

check("Test 8 — invalid winner and missing match are rejected without corruption", () => {
  assert(editMatchResult(M, "X" as "A" | "B").ok === false, "winner 'X' is rejected");
  assert(editMatchResult(M, "" as "A" | "B").ok === false, "empty winner is rejected");
  assert(editMatchResult(M, null as unknown as "A" | "B").ok === false, "null winner is rejected");

  const stored = matchById(M);
  assert(stored.status === "completed" && stored.winner === "B", "state is unharmed after rejects");
  assert(sessionOf().matches.length === 1, "still exactly one match");

  assert(editMatchResult("ghost-match", "A").ok === false, "editing a missing match is rejected");
  assert(voidMatch("ghost-match").ok === false, "voiding a missing match is rejected");
});

/* ==========================================================================
   Test 5 — voiding a completed match clears wins, losses and games played.
   ========================================================================== */

check("Test 5 — voiding the completed match zeroes every participant", () => {
  const before = sessionOf().matches.length;
  const result = voidMatch(M);
  assert(result.ok === true, "completed match is voided");
  assert(sessionOf().matches.length === before, "voiding does not create or delete a match");

  for (const name of ["P3", "P4", "P5", "P6"]) {
    const stats = statsOf(pid(name));
    assert(stats.wins === 0 && stats.losses === 0, `${name} returns to 0–0`);
    assert(
      getGamesPlayedForPlayer(live(), sid, pid(name)) === 0,
      `${name} has 0 games played`,
    );
  }
});

/* ==========================================================================
   Test 6 — the voided match stays in the record, clearly marked.
   ========================================================================== */

check("Test 6 — voided match remains stored and identifiable", () => {
  const stored = matchById(M);
  assert(stored.status === "voided", "record is marked voided");
  assert(stored.winner === undefined, "voided match carries no winner");
  assert(stored.teamA.length === 2 && stored.teamB.length === 2, "teams are preserved");
  assert(sessionOf().matches.length === 1, "still one stored match record");
});

/* ==========================================================================
   Test 7 — the voided match contributes nothing to all-time rankings.
   ========================================================================== */

check("Test 7 — voided match is excluded from all-time rankings", () => {
  const rows = getAllTimeRankings(live());
  assert(rows.length === 0, "no all-time rows when the only match is voided");
  assert(
    getPlayerAllTimeStats(live(), pid("P3")).wins === 0 &&
      getPlayerAllTimeStats(live(), pid("P3")).losses === 0,
    "P3 all-time is 0–0",
  );
});

/* ==========================================================================
   Test 12 — an already-voided match can never be resurrected.
   ========================================================================== */

check("Test 12 — editing or re-voiding a voided match is rejected", () => {
  assert(editMatchResult(M, "A").ok === false, "editing the voided match is rejected");
  assert(editMatchResult(M, "B").ok === false, "editing to the old winner is also rejected");
  assert(voidMatch(M).ok === false, "re-voiding is rejected");
  assert(matchById(M).status === "voided", "the record stays voided");
  assert(getAllTimeRankings(live()).length === 0, "it never returns to rankings");
});

/* ==========================================================================
   Test 13 — editing a winner pushes the crown to the newly derived #1.
   ========================================================================== */

check("Test 13 — winner edit reorders the session ranking and crown", () => {
  /* Four completed matches: G1 P1/P2 vs P3/P4, G2 P1/P3 vs P5/P6,
     G3 P2/P4 vs P7/P8, G4 P5/P6 vs P7/P8. */
  const games = [
    { label: "G1" as const, court: "court-1", a: ["P1", "P2"] as [string, string], b: ["P3", "P4"] as [string, string], winner: "A" as const },
    { label: "G2" as const, court: "court-2", a: ["P1", "P3"] as [string, string], b: ["P5", "P6"] as [string, string], winner: "A" as const },
    { label: "G3" as const, court: "court-3", a: ["P2", "P4"] as [string, string], b: ["P7", "P8"] as [string, string], winner: "B" as const },
    { label: "G4" as const, court: "court-1", a: ["P5", "P6"] as [string, string], b: ["P7", "P8"] as [string, string], winner: "A" as const },
  ];
  for (const game of games) {
    const started = startGame({
      courtId: game.court,
      teamA: [pid(game.a[0]), pid(game.a[1])],
      teamB: [pid(game.b[0]), pid(game.b[1])],
    });
    assert(started.ok === true, `start ${game.label}`);
    const id = started.match.id;
    if (game.label === "G1") G1 = id;
    if (game.label === "G4") G4 = id;
    assert(completeGame(id, game.winner) === true, `complete ${game.label}`);
  }
  assert(sessionOf().matches.length === 5, "4 games plus the voided match are stored");

  /* Before the correction, P1 leads at 2–0 and wears the crown. */
  const rowsBefore = getSessionRankings(live(), sid);
  assert(rankOf(rowsBefore, "P1") === 1, "P1 is rank 1 before the correction");
  assert(rowsBefore[0]!.name === "P1", "crown sits on P1");
  assert(rankOf(rowsBefore, "P4") === 8, "P4 (0–2) trails the field");

  /* Flip G1 to Team B: P3 becomes 2–0 (100%) and takes rank 1. */
  assert(editMatchResult(G1, "B").ok === true, "G1 winner is corrected");

  const rowsAfter = getSessionRankings(live(), sid);
  assert(rankOf(rowsAfter, "P3") === 1, "P3 (2–0) is the new rank 1");
  assert(rowsAfter[0]!.name === "P3", "crown follows the newly derived #1 to P3");
  assert(rankOf(rowsAfter, "P1") >= 2 && rankOf(rowsAfter, "P1") <= 7, "P1 (1–1) occupies a unique position inside the existing tie-break group");
  assert(new Set(rowsAfter.map((row) => row.rank)).size === rowsAfter.length, "every player has a unique ranking position after the winner edit");
  assert(rowsAfter.every((row, index) => row.rank === index + 1), "ranking positions remain consecutive after the winner edit");
  assert(rankOf(rowsAfter, "P2") === 8, "P2 (0–2) is last");
});

/* ==========================================================================
   Test 14 — leaderboard mirrors create → edit → void.
   ========================================================================== */

check("Test 14 — leaderboard reflects the winner edit and then the void", () => {
  /* Before the void, G4 counts: P5/P6 1–1, P7/P8 1–1. */
  assert(wl(lb().find((row) => row.name === "P5"), "P5 on board") === "1–1", "G4 appears on the leaderboard (P5 1–1)");
  assert(wl(lb().find((row) => row.name === "P7"), "P7 on board") === "1–1", "G4 appears on the leaderboard (P7 1–1)");
  assert(sessionOf().matches.filter((m) => m.status === "completed").length === 4, "4 completed matches counted");

  /* Void G4: its win disappears from the board. */
  assert(voidMatch(G4).ok === true, "G4 is voided");

  assert(wl(lb().find((row) => row.name === "P5"), "P5 on board") === "0–1", "P5 loses G4's win");
  assert(wl(lb().find((row) => row.name === "P7"), "P7 on board") === "1–0", "P7 keeps only the G3 win");
  assert(rankOf(lb(), "P3") === 1, "P3 (2–0, 100%) keeps the lead after the void");
  assert(rankOf(lb(), "P7") === 2, "P7 (1–0, 100%) takes the second unique position");
  assert(rankOf(lb(), "P8") === 3, "P8 (1–0, 100%) takes the third unique position");
  assert(rankOf(lb(), "P5") === 7, "P5 (0–1, 0%) receives a unique position after the 0–2 player");
  assert(sessionOf().matches.filter((m) => m.status === "completed").length === 3, "3 completed matches remain");
});

/* ==========================================================================
   Tail — results can be corrected even inside an ended session, and players
   never carry cached win/loss/rank fields.
   ========================================================================== */

check("tail — editing works after the session is ended; players stay clean", () => {
  endActiveSession();
  assert(getSnapshot().activeSessionId === null, "no active session remains");
  assert(sessionOf().status === "ended", "session is stored as ended");

  /* G1 currently says Team B. Flip it back to Team A inside the ended session. */
  assert(editMatchResult(G1, "A").ok === true, "ended-session match can be corrected");
  assert(getPlayerAllTimeStats(live(), pid("P1")).wins === 2, "P1 all-time back to 2–0");
  assert(getPlayerAllTimeStats(live(), pid("P1")).losses === 0, "P1 all-time has no losses");
  assert(getPlayerAllTimeStats(live(), pid("P3")).wins === 1, "P3 all-time is 1–1");
  assert(getPlayerAllTimeStats(live(), pid("P3")).losses === 1, "P3 all-time is 1–1");

  /* Architecture guard (§9): players hold no cached ranking data. */
  for (const player of live().players) {
    const keys = Object.keys(player).sort();
    assert(
      JSON.stringify(keys) === JSON.stringify(["createdAt", "id", "name", "skillLevel"]),
      `player ${player.name} has no cached stats fields (${keys.join(",")})`,
    );
  }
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

console.log(`\n=== WrenQue history acceptance ===\nPassed ${cases.length - failures}/${cases.length}`);
if (failures > 0) process.exitCode = 1;
