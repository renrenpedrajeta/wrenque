import {
  balanceSelectedPlayers,
  generateAutoFill,
  getAdjustedSessionWinRate,
  type AutoFillFilters,
} from "@/app/wrenque/lib/autofill";
import {
  endActiveSession,
  getActiveSession,
  getSnapshot,
  removeQueuedGame,
  setWinnersVsLosersEnabled,
  startSession,
  type AppState,
  type Match,
  type Player,
  type Session,
} from "@/app/wrenque/lib/store";

const iso = "2026-11-01T12:00:00.000Z";
const filters: AutoFillFilters = {
  beginner: true,
  novice: true,
  "high-novice": true,
  "lower-intermediate": true,
  "advanced-intermediate": true,
  advanced: true,
  ranked: true,
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function player(id: string, skillLevel: Player["skillLevel"] = "novice"): Player {
  return { id, name: id, skillLevel, createdAt: iso };
}

function session(
  playerIds: string[],
  matches: Match[] = [],
  options: { enabled?: boolean; queueEnteredAt?: Record<string, string> } = {},
): Session {
  return {
    id: "s",
    name: "Session",
    format: "Doubles",
    courtCount: 2,
    ...(options.enabled === undefined ? {} : { winnersVsLosersEnabled: options.enabled }),
    playerIds,
    waitingQueue: playerIds,
    queueEnteredAt: options.queueEnteredAt ?? {},
    createdAt: iso,
    status: "active",
    matches,
    queuedGames: [],
  };
}

function state(players: Player[], activeSession: Session): AppState {
  return { players, sessions: [activeSession], activeSessionId: activeSession.id };
}

function outcomeMatch(
  id: string,
  playerId: string,
  won: boolean,
  index: number,
): Match {
  return {
    id,
    sessionId: "s",
    courtId: `court-${(index % 2) + 1}`,
    teamA: [playerId, `${id}-partner`],
    teamB: [`${id}-opponent-1`, `${id}-opponent-2`],
    status: "completed",
    startedAt: iso,
    completedAt: iso,
    winner: won ? "A" : "B",
    ranked: index % 2 === 0,
  };
}

function playerMatches(id: string, wins: number, losses: number): Match[] {
  return [
    ...Array.from({ length: wins }, (_, index) => outcomeMatch(`${id}-w${index}`, id, true, index)),
    ...Array.from({ length: losses }, (_, index) => outcomeMatch(`${id}-l${index}`, id, false, wins + index)),
  ];
}

function selectedIds(proposal: { teamA: string[]; teamB: string[] }): string[] {
  return [...proposal.teamA, ...proposal.teamB].sort();
}

function withFrozenNow<T>(now: string, callback: () => T): T {
  const originalNow = Date.now;
  Date.now = () => Date.parse(now);
  try {
    return callback();
  } finally {
    Date.now = originalNow;
  }
}

function groupSpread(matchSession: Session, ids: string[]): number {
  const rates = ids
    .map((id) => getAdjustedSessionWinRate(matchSession, id))
    .filter((rate): rate is number => rate !== undefined);
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < rates.length; i++) {
    for (let j = i + 1; j < rates.length; j++) {
      sum += (rates[i]! - rates[j]!) ** 2;
      pairs++;
    }
  }
  return pairs ? sum / pairs : Number.POSITIVE_INFINITY;
}

function testApprovedSmoothingAndValidResults() {
  const matches = [
    ...playerMatches("one", 1, 0),
    ...playerMatches("two", 2, 0),
    ...playerMatches("five", 5, 0),
    ...playerMatches("nine-of-ten", 9, 1),
    ...playerMatches("eighteen-of-twenty", 18, 2),
    { ...outcomeMatch("one-voided", "one", false, 0), status: "voided" as const, winner: undefined },
    { ...outcomeMatch("one-live", "one", true, 0), status: "live" as const, completedAt: undefined },
  ];
  const sample = session(["one", "two", "five", "nine-of-ten", "eighteen-of-twenty"], matches);
  const rate = (id: string) => getAdjustedSessionWinRate(sample, id)! * 100;
  assert(Math.abs(rate("one") - 200 / 3) < 1e-10, "1/1 must smooth to 66.7% and ignore live/voided results");
  assert(rate("two") === 75, "2/2 must smooth to 75%");
  assert(Math.abs(rate("five") - 600 / 7) < 1e-10, "5/5 must smooth to 85.7%");
  assert(Math.abs(rate("nine-of-ten") - 100 * 10 / 12) < 1e-10, "9/10 must smooth to 83.3%");
  assert(Math.abs(rate("eighteen-of-twenty") - 100 * 19 / 22) < 1e-10, "18/20 must smooth to 86.4%");
  assert(getAdjustedSessionWinRate(sample, "unknown") === undefined, "zero-history rate must be unknown");
  const edited = { ...sample, matches: sample.matches.map((match) => match.id === "one-w0" ? { ...match, winner: "B" as const } : match) };
  assert(getAdjustedSessionWinRate(edited, "one") === 1 / 3, "edited outcomes must immediately change the derived signal");
  console.log("PASS Beta(1,1) rates, ranked/unranked inclusion, void/live exclusion, unknown history, and edited results");
}

function testOffAndZeroHistoryCompatibility() {
  const players = ["a", "b", "c", "d", "e"].map((id) => player(id, "lower-intermediate"));
  const offSession = session(players.map((item) => item.id));
  const onSession = { ...offSession, winnersVsLosersEnabled: true };
  const appState = state(players, offSession);
  const off = generateAutoFill(appState, offSession, filters);
  const noHistoryOn = generateAutoFill(appState, onSession, filters);
  assert(!("error" in off) && !("error" in noHistoryOn), "both modes should propose with four history-free players");
  assert(JSON.stringify(off) === JSON.stringify(noHistoryOn), "all-zero-history On mode must exactly preserve existing output");
  console.log("PASS Off-mode and all-zero-history output remain identical");
}

function testPerformanceChangesGroupOnlyAmongFairAndBalancedAlternatives() {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const wins = [10, 0, 9, 1, 8, 7, 6, 5];
  const players = ids.map((id) => player(id, "lower-intermediate"));
  const matches = ids.flatMap((id, index) => playerMatches(id, wins[index]!, 10 - wins[index]!));
  const queueEnteredAt = Object.fromEntries(ids.map((id) => [id, iso]));
  const offSession = session(ids, matches, { queueEnteredAt });
  const onSession = { ...offSession, winnersVsLosersEnabled: true };
  const appState = state(players, offSession);
  const { off, on } = withFrozenNow(iso, () => ({
    off: generateAutoFill(appState, offSession, filters),
    on: generateAutoFill(appState, onSession, filters),
  }));
  assert(!("error" in off) && !("error" in on), "both modes should find a four-player proposal");
  const offIds = selectedIds(off);
  const onIds = selectedIds(on);
  assert(JSON.stringify(offIds) !== JSON.stringify(onIds), "Winners vs. Losers should change the group when fairness and existing split score allow it");
  assert(groupSpread(onSession, onIds) < groupSpread(offSession, offIds), "On mode should select a group with more comparable adjusted rates");
  console.log(`  Off group: ${offIds.join(", ")} (spread ${groupSpread(offSession, offIds).toFixed(4)}); On group: ${onIds.join(", ")} (spread ${groupSpread(onSession, onIds).toFixed(4)})`);
  const existingSplit = balanceSelectedPlayers(appState, onSession, onIds);
  assert(existingSplit !== null, "existing split helper should accept the selected four");
  assert(JSON.stringify([...on.teamA].sort()) === JSON.stringify([...existingSplit.teamA].sort()), "Winners vs. Losers must keep the existing team A split");
  assert(JSON.stringify([...on.teamB].sort()) === JSON.stringify([...existingSplit.teamB].sort()), "Winners vs. Losers must keep the existing team B split");
  console.log("PASS performance compatibility changes the four-player group while keeping existing split scoring");
}

function testFairnessTakesPrecedenceOverPerformance() {
  const ids = ["a", "b", "c", "d", "e"];
  const players = ids.map((id) => player(id, "lower-intermediate"));
  const matches = ids.flatMap((id) => playerMatches(id, id === "a" ? 10 : 0, id === "a" ? 0 : 10));
  const queueEnteredAt = {
    a: "2020-01-01T00:00:00.000Z",
    b: "2021-01-01T00:00:00.000Z",
    c: "2022-01-01T00:00:00.000Z",
    d: "2023-01-01T00:00:00.000Z",
    e: "2024-01-01T00:00:00.000Z",
  };
  const onSession = session(ids, matches, { enabled: true, queueEnteredAt });
  const result = generateAutoFill(state(players, onSession), onSession, filters);
  assert(!("error" in result), "a practical group remains available");
  assert(selectedIds(result).includes("a"), "the longest-waiting player must not be bypassed for a more compatible group");
  console.log("PASS rotation fairness beats a more performance-compatible but less-fair group");
}

function testGamesPlayedPriorityAndInsufficientCandidates() {
  const ids = ["a", "b", "c", "d", "e"];
  const players = ids.map((id) => player(id, "lower-intermediate"));
  const matches = [
    ...playerMatches("a", 0, 1),
    ...ids.slice(1).flatMap((id) => playerMatches(id, 10, 0)),
  ];
  const onSession = session(ids, matches, { enabled: true });
  const result = generateAutoFill(state(players, onSession), onSession, filters);
  assert(!("error" in result), "a group should be available");
  assert(selectedIds(result).includes("a"), "the one-game low performer must receive priority over higher-performing players with more games");
  const threePlayers = players.slice(0, 3);
  const insufficientSession = session(threePlayers.map((item) => item.id), [], { enabled: true });
  const insufficient = generateAutoFill(state(threePlayers, insufficientSession), insufficientSession, filters);
  assert("error" in insufficient, "Winners vs. Losers must retain the existing insufficient-player fallback");
  console.log("PASS fewer-games priority over a low result and existing insufficient-player fallback");
}

async function testSessionSettingPersistenceAndLegacyDefault() {
  const values = new Map<string, string>();
  const listeners: Array<(event: { key: string | null }) => void> = [];
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage, addEventListener: (name: string, listener: (event: { key: string | null }) => void) => { if (name === "storage") listeners.push(listener); } },
  });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });
  const oldSession = {
    id: "legacy",
    name: "Legacy",
    format: "Doubles",
    courtCount: 2,
    playerIds: ["p1", "p2", "p3", "p4", "p5"],
    waitingQueue: ["p1", "p5"],
    queueEnteredAt: { p1: iso, p5: iso },
    createdAt: iso,
    status: "active",
    matches: [{
      id: "existing-completed",
      sessionId: "legacy",
      courtId: "court-1",
      teamA: ["p1", "p2"],
      teamB: ["p3", "p4"],
      status: "completed",
      startedAt: iso,
      completedAt: iso,
      winner: "A",
      ranked: false,
    }],
    queuedGames: [{
      id: "existing-queued",
      sessionId: "legacy",
      teamA: ["p2", "p3"],
      teamB: ["p4", "p5"],
      createdAt: iso,
      ranked: false,
    }],
  };
  values.set("wq.players", "[]");
  values.set("wq.sessions", JSON.stringify([oldSession]));
  values.set("wq.activeSessionId", "legacy");
  const legacy = getActiveSession(getSnapshot());
  assert(legacy?.winnersVsLosersEnabled === false, "older sessions must hydrate with Winners vs. Losers Off");
  assert(legacy.matches.length === 1 && legacy.queuedGames.length === 1, "preservation fixture must include existing completed and queued games");
  const originalGames = JSON.stringify({ matches: legacy.matches, queuedGames: legacy.queuedGames, waitingQueue: legacy.waitingQueue });
  assert(setWinnersVsLosersEnabled(true), "session toggle should accept On");
  const stored = JSON.parse(values.get("wq.sessions")!)[0] as Session;
  assert(stored.winnersVsLosersEnabled === true, "toggle must persist with the current session");
  assert(JSON.stringify({ matches: stored.matches, queuedGames: stored.queuedGames, waitingQueue: stored.waitingQueue }) === originalGames, "toggling must not mutate existing matches or queues");
  assert(removeQueuedGame("existing-queued"), "test cleanup removes the preserved queued game");
  assert(endActiveSession().ok, "legacy session can be ended for the new-session default check");
  const fresh = startSession({ name: "Fresh", courtCount: 2 });
  assert(fresh?.winnersVsLosersEnabled === false, "new sessions default Off");
  console.log("PASS legacy default, session toggle persistence, no game mutation, and new-session Off default");
}

async function run() {
  testApprovedSmoothingAndValidResults();
  testOffAndZeroHistoryCompatibility();
  testPerformanceChangesGroupOnlyAmongFairAndBalancedAlternatives();
  testFairnessTakesPrecedenceOverPerformance();
  testGamesPlayedPriorityAndInsufficientCandidates();
  await testSessionSettingPersistenceAndLegacyDefault();
  console.log("\n=== WrenQue Winners vs. Losers acceptance ===\nPassed 6/6");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

export {};
