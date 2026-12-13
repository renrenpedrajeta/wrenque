/* ==========================================================================
   ACCEPTANCE SUITE — WrenQue Rankings screenshot themes.

   The Rankings page themes are pure presentation. This suite verifies the
   contract the UI and the canvas exporter rely on: exactly five approved,
   distinct themes; a safe default for unknown ids; a complete palette mapped
   into the scoped CSS variables; and — most importantly — that theme choice
   never touches ranking data, so competition ranks, ties, wins, losses and win
   percentages are identical no matter which theme is selected.

   Browser automation is unavailable in this project, so the actual canvas
   rasterisation and on-screen preview are not exercised here; only the pure,
   deterministic parts are.

   Run with `npm run test:leaderboard-themes`.
   ========================================================================== */

import {
  addPlayer,
  checkInPlayer,
  completeGame,
  getSnapshot,
  startGame,
  startSession,
} from "@/app/wrenque/lib/store";
import {
  DEFAULT_LEADERBOARD_THEME_ID,
  getLeaderboardTheme,
  LEADERBOARD_THEMES,
  leaderboardThemeVars,
} from "@/app/wrenque/lib/leaderboard-themes";
import {
  buildExportRows,
  computeExportHeight,
  EXPORT_WIDTH,
} from "@/app/wrenque/lib/leaderboard-export";
import {
  formatWinRate,
  getSessionLeaderboard,
  type RankedPlayer,
} from "@/app/wrenque/lib/rankings";

type Case = { name: string; fn: () => void };

const cases: Case[] = [];
let failures = 0;

function check(name: string, fn: () => void) {
  cases.push({ name, fn });
}

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${message} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  );
}

let sid = "";
const idOf: Record<string, string> = {};

function pid(name: string): string {
  const id = idOf[name];
  assert(id, `missing player id for ${name}`);
  return id;
}

/* ==========================================================================
   Theme catalogue.
   ========================================================================== */

check("exactly five themes with unique ids and names", () => {
  assert(LEADERBOARD_THEMES.length === 5, "five approved themes");
  assertEqual(
    LEADERBOARD_THEMES.map((theme) => theme.id),
    ["clean", "sporty", "editorial", "afternoon", "night"],
    "ids are the five approved identities in order",
  );
  assert(
    new Set(LEADERBOARD_THEMES.map((theme) => theme.name)).size === 5,
    "names are unique",
  );
});

check("every theme has a complete palette, fonts and swatch", () => {
  for (const theme of LEADERBOARD_THEMES) {
    const tokens = Object.values(theme.palette);
    assert(
      tokens.length >= 12 && tokens.every((value) => typeof value === "string" && value.length > 0),
      `${theme.id}: palette is complete`,
    );
    assert(theme.titleFont.length > 0 && theme.bodyFont.length > 0, `${theme.id}: fonts set`);
    assert(theme.swatch.length === 3 && theme.swatch.every(Boolean), `${theme.id}: 3-swatch thumbnail`);
    assert(theme.leader.background.length > 0 && theme.leader.border.length > 0, `${theme.id}: leader treatment`);
  }
});

check("the five themes are visually distinct", () => {
  assert(new Set(LEADERBOARD_THEMES.map((t) => t.palette.surface)).size === 5, "unique board surfaces");
  assert(new Set(LEADERBOARD_THEMES.map((t) => t.palette.backdrop)).size === 5, "unique backdrops");
  assert(new Set(LEADERBOARD_THEMES.map((t) => t.palette.accent)).size === 5, "unique accents");
});

check("theme lookup defaults safely", () => {
  assertEqual(getLeaderboardTheme(DEFAULT_LEADERBOARD_THEME_ID).id, "clean", "default is Clean & Modern");
  assertEqual(getLeaderboardTheme("nope").id, "clean", "unknown id falls back to default");
  assertEqual(getLeaderboardTheme(null).id, "clean", "null id falls back to default");
  for (const theme of LEADERBOARD_THEMES) {
    assertEqual(getLeaderboardTheme(theme.id).id, theme.id, `resolves ${theme.id}`);
  }
});

check("theme config maps into the scoped CSS variables", () => {
  for (const theme of LEADERBOARD_THEMES) {
    const vars = leaderboardThemeVars(theme) as Record<string, string>;
    assertEqual(vars["--lb-surface"], theme.palette.surface, `${theme.id} surface var`);
    assertEqual(vars["--lb-ink"], theme.palette.ink, `${theme.id} ink var`);
    assertEqual(vars["--lb-accent"], theme.palette.accent, `${theme.id} accent var`);
    assertEqual(vars["--lb-leader-border"], theme.leader.border, `${theme.id} leader var`);
    assertEqual(vars["--lb-title-font"], theme.titleFont, `${theme.id} title font var`);
  }
});

/* ==========================================================================
   Ranking data — one active session that deliberately produces a tie.
   ========================================================================== */

check("setup: session with two matches producing a tie-break group", () => {
  const created = startSession({ name: "Theme QA session", courtCount: 1 });
  assert(created, "session starts");
  sid = created!.id;
  for (const name of ["H1", "H2", "H3", "H4"]) {
    const player = addPlayer(name, 3);
    assert(player, `add ${name}`);
    idOf[name] = player!.id;
    assert(checkInPlayer(player!.id), `check in ${name}`);
  }

  const first = startGame({
    courtId: "court-1",
    teamA: [pid("H1"), pid("H2")],
    teamB: [pid("H3"), pid("H4")],
  });
  assert(first.ok === true, "first match starts");
  assert(completeGame(first.match.id, "A") === true, "H1/H2 win the first match");

  const second = startGame({
    courtId: "court-1",
    teamA: [pid("H1"), pid("H3")],
    teamB: [pid("H2"), pid("H4")],
  });
  assert(second.ok === true, "second match starts");
  assert(completeGame(second.match.id, "B") === true, "H2/H4 win the second match");
});

check("ranking uses unique consecutive positions while preserving tie order", () => {
  const rows = getSessionLeaderboard(getSnapshot(), sid);
  const session = getSnapshot().sessions.find((candidate) => candidate.id === sid);
  assert(session, "ranking session remains available");
  const winningDuration = (playerName: "H1" | "H4") => {
    const playerId = pid(playerName);
    const match = session.matches.find(
      (candidate) => candidate.status === "completed" &&
        (candidate.winner === "A" ? candidate.teamA : candidate.teamB).includes(playerId),
    );
    assert(match?.completedAt, `${playerName} has a completed winning match`);
    return Date.parse(match.completedAt) - Date.parse(match.startedAt);
  };
  const h1Duration = winningDuration("H1");
  const h4Duration = winningDuration("H4");
  /* H1 and H4 share the same primary rank. Their winning-match duration is
     the approved first tie-breaker; only when it is equal should name order
     decide. The old fixed H1/H4 expectation was flaky when one match crossed
     a millisecond boundary and H4 correctly had the faster recorded win. */
  const tieOrder = h1Duration === h4Duration
    ? ["H1", "H4"]
    : h1Duration < h4Duration ? ["H1", "H4"] : ["H4", "H1"];
  const expectedNames = ["H2", ...tieOrder, "H3"];
  assertEqual(rows.map((row) => row.name), expectedNames, "order follows recorded tie-breaks");
  assertEqual(rows.map((row) => row.rank), [1, 2, 3, 4], "unique consecutive ranks");
  assertEqual(rows.map((row) => row.wins), [2, 1, 1, 0], "wins");
  assertEqual(rows.map((row) => row.losses), [0, 1, 1, 2], "losses");
});

/* ==========================================================================
   Export mapping is faithful to the ranking data.
   ========================================================================== */

check("export rows copy rank, name, wins, losses and format the rate", () => {
  const rows = getSessionLeaderboard(getSnapshot(), sid);
  const exported = buildExportRows(rows);
  assertEqual(exported.map((row) => row.rank), [1, 2, 3, 4], "unique ranks are preserved");
  assertEqual(exported.map((row) => row.name), rows.map((row) => row.name), "names preserved");
  assertEqual(exported.map((row) => row.wins), [2, 1, 1, 0], "wins preserved");
  assertEqual(exported.map((row) => row.losses), [0, 1, 1, 2], "losses preserved");
  assertEqual(
    exported.map((row) => row.winRateLabel),
    rows.map((row) => formatWinRate(row.winRate)),
    "win percentages formatted exactly as the display",
  );
  assertEqual(exported[0]!.winRateLabel, "100%", "leader is 100%");
});

check("a long player name survives the export mapping intact", () => {
  const longName = "Bartholomew Fitzgerald-Montgomery III";
  const sample: RankedPlayer = {
    playerId: "x",
    rank: 1,
    wins: 3,
    losses: 1,
    gamesPlayed: 4,
    winRate: 75,
    name: longName,
    tieBreakReason: null,
  };
  assertEqual(buildExportRows([sample])[0]!.name, longName, "name is not truncated in data");
});

/* ==========================================================================
   The image is never cropped and always grows with the player count.
   ========================================================================== */

check("export layout grows with the player count", () => {
  assert(EXPORT_WIDTH > 0, "a fixed export width");
  const empty = computeExportHeight(0);
  const one = computeExportHeight(1);
  const ten = computeExportHeight(10);
  assert(one > empty, "adding a player makes the image taller");
  assert(ten > one, "more players make the image taller");
  assertEqual(ten - one, (10 - 1) * 66, "one row of height per player (no clipping)");
});

/* ==========================================================================
   Theme choice cannot change the data.
   ========================================================================== */

check("switching themes never changes the ranking data", () => {
  const baseline = JSON.stringify(buildExportRows(getSessionLeaderboard(getSnapshot(), sid)));
  for (const theme of LEADERBOARD_THEMES) {
    const vars = leaderboardThemeVars(theme);
    assert(vars, `theme ${theme.id} produces styles`);
    const after = JSON.stringify(buildExportRows(getSessionLeaderboard(getSnapshot(), sid)));
    assertEqual(after, baseline, `data identical under ${theme.name}`);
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

console.log(`\n=== WrenQue rankings theme acceptance ===\nPassed ${cases.length - failures}/${cases.length}`);
if (failures > 0) process.exitCode = 1;
