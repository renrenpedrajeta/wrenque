/* ==========================================================================
   ACCEPTANCE SUITE — Player-facing Game Queue display.

   Covers the pure derivation that feeds the TV/scoreboard screen:

     * Game numbers are 1-based and zero-padded; labels read "NEXT UP" for the
       first game and "AFTER GAME NN" after it.
     * Only queued games are rendered, in their existing queue order, with the
       players' current names resolved; live/completed/voided matches never
       appear as upcoming games.
     * Unknown player ids degrade to a readable placeholder.

   There is no DOM here — the display component is a thin renderer over these
   helpers. Run with `npm run test:display`.
   ========================================================================== */

import { buildDisplayGames, formatGameNumber, gameLabel } from "@/app/wrenque/lib/display";
import type { AppState, Player, Session } from "@/app/wrenque/lib/store";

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

const iso = "2026-10-01T00:00:00.000Z";

function players(...entries: [string, string][]): Player[] {
  return entries.map(([id, name], index) => ({
    id,
    name,
    skillLevel: ((index % 5) + 1) as Player["skillLevel"],
    createdAt: iso,
  }));
}

/* ---- Numbering & labels -------------------------------------------------- */

check("formatGameNumber — zero-pads to two digits", () => {
  assert(formatGameNumber(1) === "01", "1 → 01");
  assert(formatGameNumber(9) === "09", "9 → 09");
  assert(formatGameNumber(10) === "10", "10 → 10");
  assert(formatGameNumber(12) === "12", "12 → 12");
});

check("gameLabel — next up, then after the previous game", () => {
  assert(gameLabel(0) === "NEXT UP", "the first game is next up");
  assert(gameLabel(1) === "AFTER GAME 01", "the second follows game 01");
  assert(gameLabel(2) === "AFTER GAME 02", "the third follows game 02");
});

/* ---- buildDisplayGames --------------------------------------------------- */

check("buildDisplayGames — only queued games, in order, with resolved names", () => {
  const state: AppState = {
    players: players(
      ["a1", "Ana"],
      ["a2", "Ben"],
      ["b1", "Cleo"],
      ["b2", "Dev"],
      ["c1", "Eve"],
      ["c2", "Finn"],
    ),
    sessions: [],
    activeSessionId: "s1",
  };
  const session: Session = {
    id: "s1",
    name: "Open Play",
    format: "Doubles",
    courtCount: 2,
    playerIds: ["a1", "a2", "b1", "b2", "c1", "c2"],
    waitingQueue: [],
    createdAt: iso,
    status: "active",
    matches: [
      {
        id: "m1",
        sessionId: "s1",
        courtId: "court-1",
        teamA: ["a1", "a2"],
        teamB: ["b1", "b2"],
        status: "live",
        startedAt: iso,
      },
      {
        id: "m2",
        sessionId: "s1",
        courtId: "court-1",
        teamA: ["a1", "a2"],
        teamB: ["b1", "b2"],
        status: "completed",
        startedAt: iso,
        completedAt: iso,
        winner: "A",
      },
    ],
    queuedGames: [
      { id: "q1", sessionId: "s1", teamA: ["a1", "a2"], teamB: ["b1", "b2"], createdAt: iso },
      { id: "q2", sessionId: "s1", teamA: ["c1", "c2"], teamB: ["a1", "b1"], createdAt: iso },
    ],
  };

  const games = buildDisplayGames(state, session);
  assert(games.length === 2, "only the two queued games are shown");
  assert(games[0]!.number === 1 && games[1]!.number === 2, "games are numbered from 01");
  assert(games[0]!.label === "NEXT UP" && games[1]!.label === "AFTER GAME 01", "labels follow order");
  assert(games[0]!.teamA.join(",") === "Ana,Ben", "Team A names resolve");
  assert(games[0]!.teamB.join(",") === "Cleo,Dev", "Team B names resolve");
  assert(games[1]!.teamA.join(",") === "Eve,Finn", "the later game keeps its teams");
  assert(
    games.every((game) => game.id === "q1" || game.id === "q2"),
    "no live or completed match leaks into the queue",
  );
});

check("buildDisplayGames — an empty or missing session yields nothing", () => {
  const state: AppState = { players: [], sessions: [], activeSessionId: null };
  assert(buildDisplayGames(state, undefined).length === 0, "no session → empty");
  const session: Session = {
    id: "s1",
    name: "Open Play",
    format: "Doubles",
    courtCount: 1,
    playerIds: [],
    waitingQueue: [],
    createdAt: iso,
    status: "active",
    matches: [],
    queuedGames: [],
  };
  assert(buildDisplayGames(state, session).length === 0, "no queued games → empty");
});

check("buildDisplayGames — unknown player ids degrade gracefully", () => {
  const state: AppState = {
    players: players(["a1", "Ana"]),
    sessions: [],
    activeSessionId: null,
  };
  const session: Session = {
    id: "s1",
    name: "Open Play",
    format: "Doubles",
    courtCount: 1,
    playerIds: ["a1"],
    waitingQueue: [],
    createdAt: iso,
    status: "active",
    matches: [],
    queuedGames: [
      { id: "q1", sessionId: "s1", teamA: ["a1", "ghost"], teamB: ["ghost2", "a1"], createdAt: iso },
    ],
  };
  const games = buildDisplayGames(state, session);
  assert(games[0]!.teamA[1] === "Unknown player", "a missing player is labelled, not dropped");
  assert(games[0]!.teamB[0] === "Unknown player", "both teams handle missing players");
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
  `\n=== WrenQue game-queue display acceptance ===\nPassed ${cases.length - failures}/${cases.length}`,
);
if (failures > 0) process.exitCode = 1;
