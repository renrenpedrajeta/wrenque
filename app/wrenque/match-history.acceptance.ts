/* ==========================================================================
   ACCEPTANCE SUITE — WrenQue Prompt 6B, Match History UI data layer.

   The Match History screen is a thin view over the Prompt 6A store actions and
   the `lib/match-history.ts` selectors. Browser automation is unavailable in
   this project (no DOM test framework is installed and adding one is out of
   scope), so these cases verify the exact logic the UI relies on: which
   matches appear in history, their recorded outcome, and that correcting or
   voiding flows through the existing store actions without deleting records.
   localStorage is absent under Node; the in-memory committed state is read.

   Run with `npm run test:match-history`.
   ========================================================================== */

import {
  addPlayer,
  checkInPlayer,
  completeGame,
  editMatchResult,
  endActiveSession,
  getSnapshot,
  startGame,
  startSession,
  voidMatch,
  type AppState,
  type Match,
  type Session,
} from "@/app/wrenque/lib/store";
import {
  getMatchHistory,
  getMatchOutcome,
  matchOutcomeLabel,
  type MatchOutcome,
} from "@/app/wrenque/lib/match-history";
import { getSessionRankings } from "@/app/wrenque/lib/rankings";

type Case = { name: string; fn: () => void };

const cases: Case[] = [];
let failures = 0;

function check(name: string, fn: () => void) {
  cases.push({ name, fn });
}

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

let sid = "";
const idOf: Record<string, string> = {};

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
function history(): Match[] {
  return getMatchHistory(sessionOf());
}
function synth(overrides: Partial<Match>): Match {
  return {
    id: "m",
    sessionId: "s",
    courtId: "court-1",
    teamA: ["a", "b"],
    teamB: ["c", "d"],
    status: "completed",
    startedAt: "2020-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/* ==========================================================================
   Setup — one active session, four checked-in players.
   ========================================================================== */

check("setup: session + four checked-in players", () => {
  const created = startSession({ name: "P6B QA session", courtCount: 2 });
  assert(created, "session starts");
  sid = created!.id;
  for (const name of ["H1", "H2", "H3", "H4"]) {
    const player = addPlayer(name, 3);
    assert(player, `add ${name}`);
    idOf[name] = player!.id;
    assert(checkInPlayer(player!.id), `check in ${name}`);
  }
});

/* ==========================================================================
   Empty history + scope.
   ========================================================================== */

check("empty history: no recorded matches", () => {
  assert(history().length === 0, "a fresh session has no history rows");
  assert(getMatchHistory(undefined).length === 0, "no session yields no history");
});

/* ==========================================================================
   A live match is not history yet.
   ========================================================================== */

check("live match is excluded from history", () => {
  const started = startGame({
    courtId: "court-1",
    teamA: [pid("H1"), pid("H2")],
    teamB: [pid("H3"), pid("H4")],
  });
  assert(started.ok === true, "match starts");
  const matchId = started.match.id;
  assert(history().length === 0, "live match does not appear in history");

  /* The UI only ever offers Edit/Void for completed rows; the store still
     rejects acting on a live match. */
  assert(editMatchResult(matchId, "A").ok === false, "live match cannot be edited");
  assert(voidMatch(matchId).ok === false, "live match cannot be voided");

  assert(completeGame(matchId, "A") === true, "live match completes with Team A");
  assert(history().length === 1, "the completed match now appears in history");
});

/* ==========================================================================
   Recorded result + identity.
   ========================================================================== */

check("completed match appears with its recorded outcome", () => {
  const [row] = history();
  assert(row, "one history row");
  assert(row!.status === "completed", "row is a completed match");
  assert(getMatchOutcome(row!) === "A", "outcome is Team A");
  assert(matchOutcomeLabel(getMatchOutcome(row!)) === "Team A won", "label reads Team A won");
  assert(row!.sessionId === sid, "row keeps its session relationship");
  assert(row!.teamA.length === 2 && row!.teamB.length === 2, "both teams are preserved");
});

/* ==========================================================================
   Editing a result updates history in place.
   ========================================================================== */

check("editing a result updates the history outcome without a duplicate", () => {
  const before = history();
  const matchId = before[0]!.id;
  const completedAt = before[0]!.completedAt;

  assert(editMatchResult(matchId, "B").ok === true, "winner corrected to Team B");

  const after = history();
  assert(after.length === 1, "still exactly one history row");
  assert(after[0]!.id === matchId, "the same record is kept");
  assert(getMatchOutcome(after[0]!) === "B", "outcome now reflects Team B");
  assert(after[0]!.completedAt === completedAt, "correction does not re-complete the match");
});

/* ==========================================================================
   Re-saving the same winner is a harmless no-op.
   ========================================================================== */

check("saving the current winner is a no-op success", () => {
  const matchId = history()[0]!.id;
  assert(editMatchResult(matchId, "B").ok === true, "same winner accepted");
  assert(history().length === 1, "no duplicate created");
  assert(getMatchOutcome(history()[0]!) === "B", "outcome unchanged");
});

/* ==========================================================================
   Voiding keeps the record and marks it voided; it leaves the rankings.
   ========================================================================== */

check("voiding preserves the record and removes it from rankings", () => {
  const before = history();
  const matchId = before[0]!.id;
  /* The previous case corrected this match to Team B, so H3/H4 are the current
     winners here. */
  const rankBefore = getSessionRankings(live(), sid).find(
    (row) => row.name === "H3",
  );
  assert(rankBefore && rankBefore.wins === 1, "H3 counts the win before the void");

  assert(voidMatch(matchId).ok === true, "match is voided");

  const after = history();
  assert(after.length === 1, "voiding never deletes a history row");
  assert(after[0]!.id === matchId, "the voided record keeps its id");
  assert(getMatchOutcome(after[0]!) === "voided", "row is marked voided");
  assert(after[0]!.winner === undefined, "voided row carries no winner");
  assert(after[0]!.teamA.length === 2 && after[0]!.teamB.length === 2, "teams survive the void");

  const rankAfter = getSessionRankings(live(), sid).find(
    (row) => row.name === "H3",
  );
  assert(rankAfter && rankAfter.wins === 0, "the voided win no longer counts");
});

/* ==========================================================================
   Voided records cannot be re-voided or edited (no un-void feature).
   ========================================================================== */

check("a voided record rejects further edits and voids", () => {
  const matchId = history()[0]!.id;
  assert(editMatchResult(matchId, "A").ok === false, "voided match cannot be edited");
  assert(voidMatch(matchId).ok === false, "already-voided match cannot be re-voided");
  assert(getMatchOutcome(history()[0]!) === "voided", "record stays voided");
});

/* ==========================================================================
   Multiple matches keep order, identity and association.
   ========================================================================== */

check("multiple matches keep order and player association", () => {
  const first = history()[0]!.id;

  const second = startGame({
    courtId: "court-2",
    teamA: [pid("H1"), pid("H3")],
    teamB: [pid("H2"), pid("H4")],
  });
  assert(second.ok === true, "second match starts");
  assert(completeGame(second.match.id, "A") === true, "second match completes");

  const rows = history();
  assert(rows.length === 2, "two history rows");
  assert(rows[0]!.id === first, "voided first match keeps its position");
  assert(rows[1]!.id === second.match.id, "new match is appended after it");
  assert(rows[1]!.teamA.includes(pid("H1")) && rows[1]!.teamA.includes(pid("H3")), "second match keeps Team A");
  assert(rows[1]!.teamB.includes(pid("H2")) && rows[1]!.teamB.includes(pid("H4")), "second match keeps Team B");
  assert(getSessionRankings(live(), sid).find((row) => row.name === "H1")!.wins === 1, "H1 has only the live result");
});

/* ==========================================================================
   Voided records remain addressable after the session ends (audit trail).
   ========================================================================== */

check("history survives session end and stays editable", () => {
  endActiveSession();
  assert(getSnapshot().activeSessionId === null, "session ended");
  assert(history().length === 2, "history rows survive the session ending");

  const liveRow = history().find((match) => getMatchOutcome(match) !== "voided");
  assert(liveRow, "a completed row is present");
  assert(editMatchResult(liveRow!.id, "B").ok === true, "ended-session result can still be corrected");
  assert(getMatchOutcome(history().find((match) => match.id === liveRow!.id)!) === "B", "correction is reflected");
});

/* ==========================================================================
   Pure outcome mapping (covers the "no result" safety case).
   ========================================================================== */

check("outcome mapping handles every match state", () => {
  const pairs: Array<[Match, MatchOutcome]> = [
    [synth({ status: "completed", winner: "A" }), "A"],
    [synth({ status: "completed", winner: "B" }), "B"],
    [synth({ status: "completed", winner: undefined }), "none"],
    [synth({ status: "voided", winner: undefined }), "voided"],
    /* Defensive: a stray winner on a voided record still reads as voided. */
    [synth({ status: "voided", winner: "A" }), "voided"],
  ];
  for (const [match, expected] of pairs) {
    assert(getMatchOutcome(match) === expected, `outcome for ${match.status}/${match.winner}`);
  }
  assert(matchOutcomeLabel("A") === "Team A won", "label A");
  assert(matchOutcomeLabel("B") === "Team B won", "label B");
  assert(matchOutcomeLabel("voided") === "Voided", "label voided");
  assert(matchOutcomeLabel("none") === "No result", "label none");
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

console.log(`\n=== WrenQue match history UI acceptance ===\nPassed ${cases.length - failures}/${cases.length}`);
if (failures > 0) process.exitCode = 1;
