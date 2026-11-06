/* ==========================================================================
   ACCEPTANCE SUITE — WrenQue Prompt 5 derived rankings.

   Every statistic must come from completed match records. Nothing here
   touches localStorage or React: the ranking helpers take a plain AppState
   and return plain numbers, which is exactly what the UI and Prompt 6
   match corrections will rely on.

   Run with `npm run test:rankings`.
   ========================================================================== */

import {
  assignCompetitionRanks,
  calculateWinRate,
  formatWinRate,
  getAllTimeRankings,
  getPlayerAllTimeStats,
  getPlayerStats,
  getSessionRankings,
  type RankedPlayer,
} from "@/app/wrenque/lib/rankings";
import type { AppState, Match, Player, Session } from "@/app/wrenque/lib/store";

type Case = { name: string; fn: () => void };

const cases: Case[] = [];
let failures = 0;

function check(name: string, fn: () => void) {
  cases.push({ name, fn });
}

function closeTo(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) < 1e-9;
}

/* ---- Fixtures ------------------------------------------------------------- */

function player(id: string, name: string = id): Player {
  return { id, name, skillLevel: 3, createdAt: "2026-10-01T00:00:00.000Z" };
}

function session(
  id: string,
  opts: Partial<Session> = {},
): Session {
  return {
    id,
    name: `Session ${id}`,
    format: "Doubles",
    courtCount: 3,
    playerIds: [],
    waitingQueue: [],
    createdAt: "2026-10-01T00:00:00.000Z",
    status: "active",
    matches: [],
    queuedGames: [],
    ...opts,
  };
}

function match(
  id: string,
  sessionId: string,
  teamA: string[],
  teamB: string[],
  status: Match["status"] = "completed",
  winner?: Match["winner"],
): Match {
  return {
    id,
    sessionId,
    courtId: "court-1",
    teamA,
    teamB,
    status,
    startedAt: "2026-10-01T00:05:00.000Z",
    completedAt: status === "completed" ? "2026-10-01T00:20:00.000Z" : undefined,
    winner,
  };
}

function makeState(
  sessions: Session[],
  players: Player[],
  activeSessionId: string | null,
): AppState {
  return { players, sessions, activeSessionId };
}

function wl(rows: RankedPlayer[], id: string): string {
  const row = rows.find((candidate) => candidate.playerId === id);
  assert(row, `missing ranked player ${id}`);
  return `${row.wins}–${row.losses}`;
}

function rankOf(rows: RankedPlayer[], id: string): number {
  const row = rows.find((candidate) => candidate.playerId === id);
  assert(row, `missing ranked player ${id}`);
  return row.rank;
}

function names(rows: RankedPlayer[]): string[] {
  return rows.map((row) => row.name);
}

/* ---- Cases ---------------------------------------------------------------- */

check("win rate math: 3–1 = 75%, 2–1 = 66.7%, 2–2 = 50%, 0–0 = 0%", () => {
  assert(closeTo(calculateWinRate(3, 1), 75), "3–1 should be 75");
  assert(closeTo(calculateWinRate(2, 1), 200 / 3), "2–1 should be 66.666…");
  assert(closeTo(calculateWinRate(2, 2), 50), "2–2 should be 50");
  assert(calculateWinRate(0, 0) === 0, "0–0 should be 0");
});

check("percent formatting: 75 → 75%, 66.666… → 66.7%, 50 → 50%, 0 → 0%", () => {
  assert(formatWinRate(75) === "75%", "75 should print as 75%");
  assert(formatWinRate(200 / 3) === "66.7%", "66.666… should print as 66.7%");
  assert(formatWinRate(50) === "50%", "50 should print as 50%");
  assert(formatWinRate(100 / 3) === "33.3%", "33.333… should print as 33.3%");
  assert(formatWinRate(0) === "0%", "0 should print as 0%");
});

check("team A win: A1/A2 +1 W, B1/B2 +1 L", () => {
  const m = match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A");
  const st = makeState([session("s", { matches: [m] })], [player("P1"), player("P2"), player("P3"), player("P4")], "s");
  assert(getPlayerStats(st, "s", "P1").wins === 1 && getPlayerStats(st, "s", "P1").losses === 0);
  assert(getPlayerStats(st, "s", "P2").wins === 1 && getPlayerStats(st, "s", "P2").losses === 0);
  assert(getPlayerStats(st, "s", "P3").losses === 1 && getPlayerStats(st, "s", "P3").wins === 0);
  assert(getPlayerStats(st, "s", "P4").losses === 1 && getPlayerStats(st, "s", "P4").wins === 0);
});

check("team B win: A1/A2 +1 L, B1/B2 +1 W", () => {
  const m = match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "B");
  const st = makeState([session("s", { matches: [m] })], [player("P1"), player("P2"), player("P3"), player("P4")], "s");
  assert(getPlayerStats(st, "s", "P1").losses === 1 && getPlayerStats(st, "s", "P1").wins === 0);
  assert(getPlayerStats(st, "s", "P3").wins === 1 && getPlayerStats(st, "s", "P3").losses === 0);
});

check("voided match contributes nothing", () => {
  const m = match("m1", "s", ["P1", "P2"], ["P3", "P4"], "voided", "A");
  const st = makeState([session("s", { matches: [m] })], [player("P1"), player("P2"), player("P3"), player("P4")], "s");
  for (const id of ["P1", "P2", "P3", "P4"]) {
    const record = getPlayerStats(st, "s", id);
    assert(record.wins === 0 && record.losses === 0, `${id} must stay 0–0`);
  }
});

check("live match contributes nothing", () => {
  const m = match("m1", "s", ["P1", "P2"], ["P3", "P4"], "live", undefined);
  const st = makeState([session("s", { matches: [m] })], [player("P1"), player("P2"), player("P3"), player("P4")], "s");
  for (const id of ["P1", "P2", "P3", "P4"]) {
    const record = getPlayerStats(st, "s", id);
    assert(record.wins === 0 && record.losses === 0);
  }
});

check("queued games contribute nothing", () => {
  const s = session("s", {
    matches: [match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A")],
    queuedGames: [
      { id: "q1", sessionId: "s", teamA: ["P5", "P6"], teamB: ["P7", "P8"], createdAt: "2026-10-01T00:00:00.000Z" },
    ],
  });
  const st = makeState([s], [player("P5"), player("P6"), player("P7"), player("P8")], "s");
  for (const id of ["P5", "P6", "P7", "P8"]) {
    const record = getPlayerStats(st, "s", id);
    assert(record.wins === 0 && record.losses === 0);
  }
});

check("session ranking matches expected W/L per player", () => {
  const matches = [
    match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
    match("m2", "s", ["P1", "P3"], ["P2", "P4"], "completed", "B"),
    match("m3", "s", ["P1", "P3"], ["P4", "P5"], "completed", "A"),
    match("m4", "s", ["P5", "P6"], ["P7", "P8"], "completed", "A"),
  ];
  const players = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const st = makeState([s], players, "s");
  const rows = getSessionRankings(st, "s");
  assert(wl(rows, "P2") === "2–0", "P2 should be 2–0");
  assert(wl(rows, "P6") === "1–0", "P6 should be 1–0");
  assert(wl(rows, "P1") === "2–1", "P1 should be 2–1");
  assert(wl(rows, "P5") === "1–1", "P5 should be 1–1");
  assert(wl(rows, "P3") === "1–2", "P3 should be 1–2");
  assert(wl(rows, "P4") === "1–2", "P4 should be 1–2");
});

check("ranking order uses unique positions and deterministic ordering inside ties", () => {
  const matches = [
    match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
    match("m2", "s", ["P1", "P3"], ["P2", "P4"], "completed", "B"),
    match("m3", "s", ["P1", "P3"], ["P4", "P5"], "completed", "A"),
    match("m4", "s", ["P5", "P6"], ["P7", "P8"], "completed", "A"),
  ];
  const players = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const st = makeState([s], players, "s");
  const rows = getSessionRankings(st, "s");

  assert(rankOf(rows, "P2") === 1, "P2 takes the first position among 100% players");
  assert(rankOf(rows, "P6") === 2, "P6 takes the next unique position in the tie group");
  assert(rankOf(rows, "P1") === 3, "66.7% resumes at the next free rank (3)");
  assert(rankOf(rows, "P5") === 4, "50% ranks fourth");
  assert(names(rows).slice(0, 4).join(",") === "P2,P6,P1,P5", "existing deterministic tie-breaker order is preserved");
  assert(rankOf(rows, "P3") === 5 && rankOf(rows, "P4") === 6, "P3/P4 occupy consecutive positions in their tie group");
  assert(rankOf(rows, "P7") === 7 && rankOf(rows, "P8") === 8, "P7/P8 occupy consecutive positions in their tie group");
});

check("crown follows rank 1: changing results moves the #1 player", () => {
  const before = [
    match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
    match("m2", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
  ];
  const stBefore = makeState([session("s", { matches: before })], [player("P1"), player("P2"), player("P3"), player("P4")], "s");
  const rank1Before = getSessionRankings(stBefore, "s").find((row) => row.rank === 1)!;
  assert(rank1Before.playerId === "P1", "P1 is rank 1 (and wears the crown) at 2–0");

  const after = [
    ...before,
    match("m3", "s", ["P3", "P5"], ["P1", "P6"], "completed", "A"),
    match("m4", "s", ["P3", "P5"], ["P2", "P4"], "completed", "A"),
  ];
  const stAfter = makeState(
    [session("s", { matches: after })],
    [player("P1"), player("P2"), player("P3"), player("P4"), player("P5"), player("P6")],
    "s",
  );
  const rank1After = getSessionRankings(stAfter, "s").find((row) => row.rank === 1)!;
  assert(rank1After.playerId === "P5", "P5 overtakes P1 for rank 1, so the crown moves");
});

check("active session includes checked-in 0–0 players at the bottom", () => {
  const matches = [match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A")];
  const players = ["P1", "P2", "P3", "P4", "P9"].map((id) => player(id));
  const s = session("s", {
    status: "active",
    playerIds: players.map((p) => p.id),
    matches,
  });
  const st = makeState([s], players, "s");
  const rows = getSessionRankings(st, "s");
  assert(rows.length === 5, "checked-in zero-games player appears in the session list");
  const zero = rows.find((row) => row.playerId === "P9")!;
  assert(zero.wins === 0 && zero.losses === 0 && closeTo(zero.winRate, 0), "checked-in player has 0 W / 0 L / 0%");
  assert(zero.rank === 5, "0–0 checked-in player receives a unique position after players with losses");
});

check("ended session lists participants only (no manufactured zeros)", () => {
  const matches = [match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A")];
  const players = ["P1", "P2", "P3", "P4", "P9"].map((id) => player(id));
  const s = session("s", {
    status: "ended",
    playerIds: players.map((p) => p.id),
    matches,
  });
  const st = makeState([s], players, "s");
  const rows = getSessionRankings(st, "s");
  assert(rows.every((row) => row.playerId !== "P9"), "P9 never played, so P9 must not appear");
  assert(rows.length === 4);
});

check("all time aggregates completed matches across sessions", () => {
  const s1 = session("s1", {
    matches: [
      match("a", "s1", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
      match("b", "s1", ["P1", "P3"], ["P2", "P4"], "completed", "B"),
    ].concat([
      match("c", "s1", ["P1", "P4"], ["P3", "P2"], "completed", "A"),
    ]),
  });
  /* s1 = P1 2W 1L, P2 2W 1L, P3 0W 3L, P4 2W 1L */
  const s2 = session("s2", {
    matches: [
      match("d", "s2", ["P1", "P2"], ["P5", "P3"], "completed", "A"),
      match("e", "s2", ["P1", "P3"], ["P6", "P2"], "completed", "A"),
    ],
  });
  /* s2 = P1 2W 0L, P2 1W 1L, P3 1W 1L, P5 0W 1L, P6 0W 1L */
  const players = ["P1", "P2", "P3", "P4", "P5", "P6"].map((id) => player(id));
  const st = makeState([s1, s2], players, "s2");

  assert(getPlayerAllTimeStats(st, "P1").wins === 4 && getPlayerAllTimeStats(st, "P1").losses === 1, "P1 all time is 4–1");
  assert(getPlayerAllTimeStats(st, "P3").wins === 1 && getPlayerAllTimeStats(st, "P3").losses === 4, "P3 all time is 1–4");

  const rows = getAllTimeRankings(st);
  const p1 = rows.find((row) => row.playerId === "P1")!;
  assert(closeTo(p1.winRate, 80), "aggregate win rate is 4/(4+1) = 80%, not an average of session rates");
  assert(rankOf(rows, "P1") === 1);
});

check("all time excludes players who never played", () => {
  const s1 = session("s1", { matches: [match("a", "s1", ["P1", "P2"], ["P3", "P4"], "completed", "A")] });
  const players = ["P1", "P2", "P3", "P4", "P9"].map((id) => player(id));
  const st = makeState([s1], players, "s1");
  const rows = getAllTimeRankings(st);
  assert(rows.length === 4);
  assert(rows.every((row) => row.playerId !== "P9"));
});

check("voided match disappears from all time and rankings immediately", () => {
  const completed = match("a", "s1", ["P1", "P2"], ["P3", "P4"], "completed", "A");
  const players = ["P1", "P2", "P3", "P4"].map((id) => player(id));
  const stWith = makeState([session("s1", { matches: [completed] })], players, "s1");
  assert(getPlayerStats(stWith, "s1", "P1").wins === 1);

  const stVoided = makeState(
    [session("s1", { matches: [match("a", "s1", ["P1", "P2"], ["P3", "P4"], "voided", undefined)] })],
    players,
    "s1",
  );
  assert(getPlayerStats(stVoided, "s1", "P1").wins === 0);
  assert(getAllTimeRankings(stVoided).length === 0, "no rows when every match is voided");
});

check("correcting a winner flips the ranking without any stored totals", () => {
  const players = ["P1", "P2", "P3", "P4"].map((id) => player(id));
  const aWins = match("a", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A");
  const stA = makeState([session("s", { matches: [aWins] })], players, "s");
  assert(wl(getSessionRankings(stA, "s"), "P1") === "1–0");
  assert(wl(getSessionRankings(stA, "s"), "P3") === "0–1");

  const bWins = match("a", "s", ["P1", "P2"], ["P3", "P4"], "completed", "B");
  const stB = makeState([session("s", { matches: [bWins] })], players, "s");
  assert(wl(getSessionRankings(stB, "s"), "P1") === "0–1", "same match with Team B winning flips it");
  assert(wl(getSessionRankings(stB, "s"), "P3") === "1–0", "and P3 now leads the season");
  assert(rankOf(getSessionRankings(stB, "s"), "P3") === 1, "crown moves to P3");
});

/* ---- Prompt 6B tie coverage ---------------------------------------------- */

check("tie for first receives unique consecutive positions", () => {
  const matches = [match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A")];
  const players = ["P1", "P2", "P3", "P4"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const rows = getSessionRankings(makeState([s], players, "s"), "s");
  assert(rankOf(rows, "P1") === 1 && rankOf(rows, "P2") === 2, "the 100% players take positions 1 and 2");
  assert(rankOf(rows, "P3") === 3 && rankOf(rows, "P4") === 4, "the 0% players take positions 3 and 4");
});

check("tie for second receives unique consecutive positions", () => {
  const matches = [
    match("m1", "s", ["P1", "P2"], ["P3", "P4"], "completed", "A"),
    match("m2", "s", ["P1", "P3"], ["P2", "P4"], "completed", "A"),
  ];
  /* P1 2–0 (100%), P2 1–1 (50%), P3 1–1 (50%), P4 0–2 (0%). */
  const players = ["P1", "P2", "P3", "P4"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const rows = getSessionRankings(makeState([s], players, "s"), "s");
  assert(rankOf(rows, "P1") === 1, "the sole leader is rank 1");
  assert(rankOf(rows, "P2") === 2 && rankOf(rows, "P3") === 3, "the tied 50% players take positions 2 and 3");
  assert(rankOf(rows, "P4") === 4, "the next player keeps the next unique position");
});

check("tie for third receives unique consecutive positions", () => {
  const matches = [
    match("m1", "s", ["P1", "P2"], ["P5", "P6"], "completed", "A"),
    match("m2", "s", ["P1", "P3"], ["P5", "P2"], "completed", "A"),
    match("m3", "s", ["P1", "P6"], ["P5", "P4"], "completed", "A"),
    match("m4", "s", ["P2", "P4"], ["P3", "P6"], "completed", "A"),
  ];
  /* P1 3–0 (100%), P2 2–1 (66.7%), P3 1–1 (50%), P4 1–1 (50%),
     P6 1–2 (33.3%), P5 0–3 (0%). */
  const players = ["P1", "P2", "P3", "P4", "P5", "P6"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const rows = getSessionRankings(makeState([s], players, "s"), "s");
  assert(rankOf(rows, "P1") === 1 && rankOf(rows, "P2") === 2, "the top two are distinct");
  assert(rankOf(rows, "P3") === 3 && rankOf(rows, "P4") === 4, "the two 50% players take positions 3 and 4");
  assert(rankOf(rows, "P6") === 5, "33.3% takes the next unique position");
  assert(rankOf(rows, "P5") === 6, "the 0% player is last");
});

check("three or more tied leaders receive unique consecutive positions", () => {
  const matches = [
    match("m1", "s", ["P1", "P2"], ["P4", "P5"], "completed", "A"),
    match("m2", "s", ["P3", "P6"], ["P7", "P8"], "completed", "A"),
  ];
  const players = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"].map((id) => player(id));
  const s = session("s", { playerIds: players.map((p) => p.id), matches });
  const rows = getSessionRankings(makeState([s], players, "s"), "s");
  for (const [index, id] of ["P1", "P2", "P3", "P6"].entries()) {
    assert(rankOf(rows, id) === index + 1, `${id} receives unique tie-group position ${index + 1}`);
  }
  assert(rankOf(rows, "P4") === 5, "the four 0% players resume at rank 5");
});

check("different precise percentages are not tied just because they display the same", () => {
  const a = calculateWinRate(19, 21); // 19/40 = 47.5%
  const b = calculateWinRate(28, 31); // 28/59 = 47.4576…%
  assert(a !== b, "the two underlying rates are different");
  assert(formatWinRate(a) === formatWinRate(b), "yet both display as 47.5%");
  const ranks = assignCompetitionRanks([a, b]);
  assert(ranks[0] === 1 && ranks[1] === 2, "distinct precise rates get distinct ranks");
});

/* ---- Runner --------------------------------------------------------------- */

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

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

console.log(`\n=== WrenQue rankings acceptance ===\nPassed ${cases.length - failures}/${cases.length}`);
if (failures > 0) process.exitCode = 1;
