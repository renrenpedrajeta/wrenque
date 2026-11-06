export {};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function run() {
  const values = new Map<string, string>();
  const storageListeners: Array<(event: { key: string | null }) => void> = [];
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage, addEventListener: (name: string, listener: (event: { key: string | null }) => void) => {
      if (name === "storage") storageListeners.push(listener);
    } },
  });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

  const store = await import("@/app/wrenque/lib/store");
  const rankings = await import("@/app/wrenque/lib/rankings");
  const history = await import("@/app/wrenque/lib/match-history");
  const stats = await import("@/app/wrenque/lib/stats");
  const autofill = await import("@/app/wrenque/lib/autofill");

  const session = store.startSession({ name: "Add Game Ranked QA", courtCount: 2 });
  assert(session, "two-court QA session starts");
  const players = Array.from({ length: 8 }, (_, index) => {
    const player = store.addPlayer(`QA Player ${index + 1}`, "novice");
    assert(player, `player ${index + 1} is registered`);
    assert(store.checkInPlayer(player.id), `player ${index + 1} is checked in`);
    return player;
  });
  const ids = players.map((player) => player.id);
  const active = () => store.getActiveSession(store.getSnapshot())!;

  const rankedGame = store.addQueuedGame({ teamA: ids.slice(0, 2), teamB: ids.slice(2, 4), ranked: true });
  assert(rankedGame.ok, "ranked game is queued");
  assert(store.getQueueEligiblePlayerIds(active()).join(",") === ids.slice(4).join(","), "direct-start eligibility excludes all players reserved in Game Queue");
  assert(active().waitingQueue.join(",") === ids.slice(4).join(","), "queue creation removes reserved players and preserves the remaining FIFO order");

  const snapshotBeforeRejectedStart = JSON.stringify({
    queuedGames: active().queuedGames,
    waitingQueue: active().waitingQueue,
    queueEnteredAt: active().queueEnteredAt,
    matches: active().matches,
    courts: store.getCourts(active()),
  });
  const rejectedDirectStart = store.startGame({ courtId: "court-2", teamA: ids.slice(0, 2), teamB: ids.slice(2, 4) });
  assert(!rejectedDirectStart.ok, "store rejects starting Game Queue-reserved players through Live Courts");
  assert(JSON.stringify({ queuedGames: active().queuedGames, waitingQueue: active().waitingQueue, queueEnteredAt: active().queueEnteredAt, matches: active().matches, courts: store.getCourts(active()) }) === snapshotBeforeRejectedStart, "rejected direct start leaves queue, FIFO positions, timestamps, matches, and courts unchanged");

  const liveRanked = store.startQueuedGame(rankedGame.game.id, "court-1");
  assert(liveRanked.ok, "queued ranked game starts on an available court");
  assert(!active().queuedGames.some((game) => [...game.teamA, ...game.teamB].some((id) => liveRanked.match.teamA.concat(liveRanked.match.teamB).includes(id))), "players do not remain reserved in a queued game after starting");
  assert(store.completeGame(liveRanked.match.id, "A"), "ranked match completes");
  assert(active().waitingQueue.join(",") === [...ids.slice(4), ...ids.slice(0, 4)].join(","), "completed players return to the FIFO tail in Team A then Team B order");
  const waitingTimestampsBeforeUnranked = { ...active().queueEnteredAt };
  const rankedRows = rankings.getSessionRankings(store.getSnapshot(), session.id);
  assert(rankings.getPlayerStats(store.getSnapshot(), session.id, ids[0]!).wins === 1, "ranked result contributes to official wins");

  const unrankedGame = store.addQueuedGame({ teamA: ids.slice(4, 6), teamB: ids.slice(6, 8), ranked: false });
  assert(unrankedGame.ok, "unranked game is queued");
  const liveUnranked = store.startQueuedGame(unrankedGame.game.id, "court-2");
  assert(liveUnranked.ok && liveUnranked.match.ranked === false, "starting a queued unranked game preserves ranked=false");
  assert(store.completeGame(liveUnranked.match.id, "B"), "unranked match completes");
  assert(active().matches.find((match) => match.id === liveUnranked.match.id)?.ranked === false, "completion preserves the match ranked flag");
  assert(JSON.stringify(rankings.getSessionRankings(store.getSnapshot(), session.id)) === JSON.stringify(rankedRows), "unranked result does not change official ranking rows or positions");
  assert(rankings.getPlayerStats(store.getSnapshot(), session.id, ids[6]!).wins === 0, "unranked winner receives no official ranking win");
  assert(history.getMatchHistory(active()).length === 2 && history.getMatchHistory(active()).some((match) => match.id === liveUnranked.match.id), "ranked and unranked completed matches both remain in Match History");
  assert(stats.getGamesPlayedForPlayer(store.getSnapshot(), session.id, ids[6]!) === 1, "unranked result remains part of current-session games-played estimates");
  const beforeUnrankedSession = {
    ...active(),
    matches: active().matches.filter((match) => match.id !== liveUnranked.match.id),
  };
  const base = autofill.getStrengthEstimate(store.getSnapshot(), beforeUnrankedSession, ids[6]!);
  const withUnranked = autofill.getStrengthEstimate(store.getSnapshot(), active(), ids[6]!);
  assert(withUnranked > base, "unranked win still informs the current-session matchmaking strength estimate");
  for (const id of ids.slice(0, 4)) {
    assert(waitingTimestampsBeforeUnranked[id] === active().queueEnteredAt?.[id], "players who kept waiting retain their FIFO wait timestamps");
  }
  assert(active().waitingQueue.slice(-4).join(",") === ids.slice(4).join(","), "players from the unranked match return to the end of Main Waiting Queue");

  const rawSessions = JSON.parse(values.get("wq.sessions") ?? "[]") as Array<Record<string, unknown>>;
  const rawCurrent = rawSessions.find((item) => item.id === session.id)!;
  const rawMatches = rawCurrent.matches as Array<Record<string, unknown>>;
  assert(rawMatches.find((match) => match.id === liveRanked.match.id)?.ranked === true, "ranked flag is written to localStorage");
  assert(rawMatches.find((match) => match.id === liveUnranked.match.id)?.ranked === false, "unranked flag is written to localStorage");

  const legacySessionId = "legacy-no-ranked-field-session";
  rawSessions.push({
    id: legacySessionId,
    name: "Legacy ranked-by-default session",
    format: "Doubles",
    courtCount: 1,
    playerIds: ids.slice(0, 4),
    waitingQueue: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "ended",
    matches: [{
      id: "legacy-match-without-ranked",
      sessionId: legacySessionId,
      courtId: "court-1",
      teamA: ids.slice(0, 2),
      teamB: ids.slice(2, 4),
      status: "completed",
      startedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:30:00.000Z",
      winner: "A",
    }],
    queuedGames: [],
  });
  values.set("wq.sessions", JSON.stringify(rawSessions));
  for (const listener of storageListeners) listener({ key: "wq.sessions" });
  await Promise.resolve();
  await Promise.resolve();

  const restored = store.getSnapshot();
  const restoredSession = restored.sessions.find((item) => item.id === session.id)!;
  assert(restoredSession.matches.find((match) => match.id === liveRanked.match.id)?.ranked === true, "reload restores ranked=true");
  assert(restoredSession.matches.find((match) => match.id === liveUnranked.match.id)?.ranked === false, "reload restores ranked=false");
  assert(JSON.stringify(rankings.getSessionRankings(restored, session.id)) === JSON.stringify(rankedRows), "reload preserves official ranking totals and order");
  const legacy = restored.sessions.find((item) => item.id === legacySessionId)!;
  assert(legacy.matches[0]?.ranked === true, "legacy matches without ranked metadata default to ranked for backward compatibility");
  assert(rankings.getPlayerStats(restored, legacySessionId, ids[0]!).wins === 1, "legacy match still contributes to official rankings");

  console.log("PASS direct Live Courts reservation guard, queued game start, FIFO return, ranked/unranked completion, Match History, estimates, reload, and legacy ranked fallback");
}

void run();
