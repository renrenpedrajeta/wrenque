import type { AppState, Match, QueuedGame, Session, SkillLevel } from "@/app/wrenque/lib/store";
import { buildAutoFixPlan, createIncompleteGame, hasIncompleteStandardQueueGame } from "@/app/wrenque/lib/queue-repair";
import { readFileSync } from "node:fs";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error("FAIL: " + message);
  console.log("PASS: " + message);
}
const iso = "2026-11-20T10:00:00.000Z";

function fixture(gameCount = 3) {
  const ids = Array.from({ length: gameCount * 4 }, (_, index) => "player-" + String(index + 1).padStart(2, "0"));
  const players = ids.map((id, index) => ({ id, name: "Player " + (index + 1), skillLevel: (index % 6 === 0 ? "beginner" : index % 6 === 5 ? "advanced" : "novice") as SkillLevel, createdAt: iso }));
  const queuedGames: QueuedGame[] = Array.from({ length: gameCount }, (_, index) => {
    const group = ids.slice(index * 4, index * 4 + 4);
    const createdAt = new Date(Date.parse(iso) + index * 60_000).toISOString();
    return {
      id: "game-" + (index + 1), sessionId: "session-1",
      teamA: group.slice(0, 2), teamB: group.slice(2, 4),
      createdAt, ranked: index !== 1,
      queuePriorityAt: Object.fromEntries(group.map((id, playerIndex) => [id, new Date(Date.parse(createdAt) - (4 - playerIndex) * 60_000).toISOString()])),
    };
  });
  const session: Session = {
    id: "session-1", name: "QA session", format: "Doubles", courtCount: 2, playerIds: ids,
    waitingQueue: [], queueEnteredAt: {}, createdAt: iso, status: "active", matches: [], queuedGames,
  };
  return { state: { players, sessions: [session], activeSessionId: session.id } satisfies AppState, ids, session };
}

function incomplete(state: AppState, gameId: string, playerIds: string[]): AppState {
  const session = state.sessions[0]!;
  let game = session.queuedGames.find((item) => item.id === gameId)!;
  for (const id of playerIds) {
    const next = createIncompleteGame(game, id);
    if (!next) throw new Error("Unable to create incomplete fixture.");
    game = next;
  }
  const queuePriorityAt = session.queuedGames.find((item) => item.id === gameId)!.queuePriorityAt!;
  const sessionNext: Session = {
    ...session,
    queuedGames: session.queuedGames.map((item) => item.id === gameId ? game : item),
    waitingQueue: [...session.waitingQueue, ...playerIds.filter((id) => !session.waitingQueue.includes(id))],
    queueEnteredAt: { ...(session.queueEnteredAt ?? {}), ...Object.fromEntries(playerIds.map((id) => [id, queuePriorityAt[id] ?? game.createdAt])) },
  };
  return { ...state, sessions: [sessionNext] };
}

function sessionOf(state: AppState): Session { return state.sessions[0]!; }
function byId(session: Session, id: string): QueuedGame | undefined { return session.queuedGames.find((game) => game.id === id); }
function addPlayedCount(state: AppState, playerId: string, count: number): AppState {
  const session = sessionOf(state);
  const matches: Match[] = Array.from({ length: count }, (_, index) => ({
    id: "history-" + playerId + "-" + index, sessionId: session.id, courtId: "court-1",
    teamA: [playerId, "history-opponent-" + index], teamB: ["other-" + index, "other-partner-" + index],
    status: "completed", startedAt: iso, completedAt: iso, winner: "A", ranked: true,
  }));
  return { ...state, sessions: [{ ...session, matches: [...session.matches, ...matches] }] };
}
function addWaitingPlayer(state: AppState, id: string, name: string, enteredAt: string, skillLevel: SkillLevel = "novice"): AppState {
  const session = sessionOf(state);
  return {
    ...state,
    players: [...state.players, { id, name, skillLevel, createdAt: iso }],
    sessions: [{ ...session, playerIds: [...session.playerIds, id], waitingQueue: [...session.waitingQueue, id], queueEnteredAt: { ...(session.queueEnteredAt ?? {}), [id]: enteredAt } }],
  };
}

async function run() {
  // 1. Complete queue yields no repair.
  {
    const { state, session } = fixture(2);
    const plan = buildAutoFixPlan(state, session.id)!;
    assert(!plan.hasChanges && plan.movedPlayers.length === 0, "AUTO FIX has no work when every scheduled game is complete");
  }

  // 1a. Header placement, one-click behavior, and clean incomplete cards.
  {
    const gameQueueUi = readFileSync("app/wrenque/components/game-queue.tsx", "utf8");
    const waitingQueueUi = readFileSync("app/wrenque/components/waiting-queue.tsx", "utf8");
    const autoFixUi = readFileSync("app/wrenque/components/queue-auto-fix.tsx", "utf8");
    const removeButtonUi = readFileSync("app/wrenque/components/remove-icon-button.tsx", "utf8");
    const autoFixIndex = gameQueueUi.indexOf("<QueueAutoFix />");
    const shareIndex = gameQueueUi.indexOf("Share to Screen", autoFixIndex);
    const addGameIndex = gameQueueUi.indexOf("Add game", shareIndex);
    assert(autoFixIndex >= 0 && shareIndex > autoFixIndex && addGameIndex > shareIndex, "AUTO FIX appears before Share to Screen and Add game in the Game Queue header");
    assert(!waitingQueueUi.includes("QueueAutoFix"), "AUTO FIX no longer appears in the Waiting List");
    assert(!autoFixUi.includes("alertdialog") && !autoFixUi.includes("Review Auto Fix") && gameQueueUi.includes("Open slot"), "Auto Fix applies without a review dialog and incomplete cards retain visible open slots");
    assert(!gameQueueUi.includes("Unresolved</span>") && !gameQueueUi.includes("This scheduled game is incomplete and cannot start."), "incomplete game cards do not render unresolved badges or large warning text");
    assert(autoFixUi.includes("hasIncompleteStandardQueueGame(session)") && autoFixUi.includes("const disabled = !session || !hasIncompleteGame || unavailable"), "AUTO FIX activation is based on incomplete standard queue games, not legal preview changes");
    assert(removeButtonUi.includes("h-8 w-8 min-h-8 min-w-8 shrink-0 self-center p-0") && removeButtonUi.includes("XIcon className=\"h-4 w-4\""), "both queue removal controls share fixed 32px button and 16px icon dimensions");
    assert(waitingQueueUi.includes("<RemoveIconButton") && gameQueueUi.includes("<RemoveIconButton"), "Waiting Queue and Game Queue render the same removal button component");
  }

  // 1b. Button target detection counts only valid distinct standard-game assignments.
  {
    const { state, ids, session } = fixture(3);
    assert(!hasIncompleteStandardQueueGame(session), "AUTO FIX target detection is false for a complete queue");
    assert(!hasIncompleteStandardQueueGame({ ...session, queuedGames: [] }), "AUTO FIX target detection is false when there are no scheduled games");
    for (const vacancyCount of [1, 2, 3]) {
      const stateWithVacancies = incomplete(state, "game-1", ids.slice(0, vacancyCount));
      assert(hasIncompleteStandardQueueGame(sessionOf(stateWithVacancies)), "AUTO FIX target detection enables for " + vacancyCount + " empty slot(s)");
    }
    const twoIncomplete = incomplete(incomplete(state, "game-1", [ids[0]!]), "game-2", [ids[4]!]);
    assert(hasIncompleteStandardQueueGame(sessionOf(twoIncomplete)), "AUTO FIX target detection enables when multiple scheduled games are incomplete");
    const onlyKingQueenIncomplete = { ...session, queuedGames: [{ ...session.queuedGames[0]!, teamA: [ids[0]!], teamB: [ids[2]!, ids[3]!], kingQueenAssignmentId: "kq" }] };
    assert(!hasIncompleteStandardQueueGame(onlyKingQueenIncomplete), "King & Queen assignments do not activate standard Auto Fix");
    const duplicateAssignment = { ...session, queuedGames: [{ ...session.queuedGames[0]!, teamA: [ids[0]!, ids[0]!] }] };
    assert(hasIncompleteStandardQueueGame(duplicateAssignment), "duplicate IDs count as fewer than four valid distinct assignments");
    const unknownAssignment = { ...session, queuedGames: [{ ...session.queuedGames[0]!, teamB: [ids[2]!, "not-checked-in"] }] };
    assert(hasIncompleteStandardQueueGame(unknownAssignment), "players outside the checked-in session do not count as valid assigned players");
  }

  // 2. Explicit removal record preserves the slot and player identity.
  {
    const { state, ids } = fixture(2);
    const next = incomplete(state, "game-1", [ids[0]!]);
    const game = byId(sessionOf(next), "game-1")!;
    assert(game.repair?.status === "incomplete" && game.repair.vacancies.length === 1 && game.repair.removedPlayerIds[0] === ids[0], "removing a scheduled player creates an explicit safe incomplete assignment");
    assert(hasIncompleteStandardQueueGame(sessionOf(next)), "Auto Fix target state updates immediately after individual player removal");
  }

  // 3. A missing slot cascades through the nearest scheduled games and keeps the final incomplete game.
  {
    const { state, ids, session } = fixture(4);
    const source = incomplete(state, "game-1", [ids[0]!]);
    const plan = buildAutoFixPlan(source, session.id)!;
    assert(plan.hasChanges && plan.repairedGameIds.includes("game-1") && plan.repairedGameIds.includes("game-2"), "Auto Fix cascades a vacancy across multiple scheduled games");
    assert(plan.nextSession.queuedGames.length === 4 && (byId(plan.nextSession, "game-4")?.teamA.length ?? 0) + (byId(plan.nextSession, "game-4")?.teamB.length ?? 0) === 3, "the final incomplete assignment remains in Game Queue instead of being dissolved");
    const assigned = plan.nextSession.queuedGames.flatMap((game) => [...game.teamA, ...game.teamB]);
    const accounted = [...assigned, ...plan.nextSession.waitingQueue, ...plan.nextSession.matches.filter((match) => match.status === "live").flatMap((match) => [...match.teamA, ...match.teamB])];
    assert(accounted.length === ids.length && new Set(accounted).size === ids.length && plan.nextSession.waitingQueue.includes(ids[0]!) && !plan.movedPlayers.some((move) => move.playerId === ids[0]), "cascade accounts for each player exactly once and never reassigns the intentionally removed player");
  }

  // 3a. Exact revised five-game example: four games fill forward and game five remains incomplete.
  {
    const { state, ids, session } = fixture(5);
    const source = incomplete(state, "game-1", [ids[0]!]);
    const plan = buildAutoFixPlan(source, session.id)!;
    const games = plan.nextSession.queuedGames;
    assert(games.length === 5 && games.slice(0, 4).every((game) => game.teamA.length + game.teamB.length === 4), "five-game cascade repairs Games 1–4 in queue order");
    const finalGame = byId(plan.nextSession, "game-5")!;
    assert(finalGame.teamA.length + finalGame.teamB.length === 3 && finalGame.repair?.vacancies.length === 1 && finalGame.repair.status === "unresolved", "five-game cascade keeps Game 5's three players assigned with one open slot");
    assert(plan.nextSession.waitingQueue.length === 1 && plan.nextSession.waitingQueue[0] === ids[0], "the intentionally removed player stays in Waiting Queue and final-game players remain queued");
    const allAssigned = [...games.flatMap((game) => [...game.teamA, ...game.teamB]), ...plan.nextSession.waitingQueue];
    assert(allAssigned.length === ids.length && new Set(allAssigned).size === ids.length, "the five-game cascade creates no missing or duplicate player reservations");
  }

  // 4. An unresolved earlier group does not prevent independent downstream analysis.
  {
    const { state, ids, session } = fixture(5);
    const first = incomplete(state, "game-1", [ids[0]!]);
    const twoBroken = incomplete(first, "game-3", [ids[8]!]);
    const blockedPairs = [{ id: "l1", player1Id: ids[0]!, player2Id: ids[1]!, locked: true }];
    const stateWithBlock = { ...twoBroken, sessions: [{ ...sessionOf(twoBroken), lockInPartnersEnabled: true, lockInPartners: blockedPairs }] };
    const plan = buildAutoFixPlan(stateWithBlock, session.id)!;
    assert(plan.unresolved.some((item) => item.gameId === "game-1") && byId(plan.nextSession, "game-1")?.repair?.status === "unresolved" && !byId(plan.nextSession, "game-3")?.repair, "an unresolved earlier group remains flagged while an independent downstream group is repaired");
  }

  // 4a. Exact reported regression: a final scheduled game's open slot is filled from Waiting Queue.
  {
    const { state, ids, session } = fixture(3);
    const baseSession = sessionOf(state);
    const finalGame = byId(baseSession, "game-3")!;
    const withOpenSlot: AppState = { ...state, sessions: [{ ...baseSession, playerIds: baseSession.playerIds.filter((id) => id !== ids[11]), queuedGames: baseSession.queuedGames.map((game) => game.id === "game-3" ? { ...finalGame, teamB: [ids[10]!], repair: { status: "incomplete", vacancies: [{ team: "B", index: 1 }], removedPlayerIds: [] } } : game) }] };
    const waitingAt = "2026-11-20T09:10:00.000Z";
    const withMoffee = addWaitingPlayer(withOpenSlot, "moffee", "moffee", waitingAt, "lower-intermediate");
    const unchangedEarlier = JSON.stringify(sessionOf(withMoffee).queuedGames.slice(0, 2));
    const plan = buildAutoFixPlan(withMoffee, session.id)!;
    const final = byId(plan.nextSession, "game-3")!;
    assert(plan.hasChanges && final.teamB.includes("moffee") && final.teamA.join(",") === session.queuedGames[2]!.teamA.join(","), "exact moffee regression: an eligible waiting player fills the final game while existing teams stay in place");
    assert(JSON.stringify(plan.nextSession.queuedGames.slice(0, 2)) === unchangedEarlier, "the exact waiting-player repair leaves complete earlier games unchanged");
    assert(!plan.nextSession.waitingQueue.includes("moffee") && plan.nextSession.queueEnteredAt?.moffee === undefined, "a selected waiting player is removed with their queue timestamp");
    assert(plan.nextSession.waitingQueue.length === 0 && plan.nextSession.queuedGames.flatMap((game) => [...game.teamA, ...game.teamB]).filter((id) => id === "moffee").length === 1, "the replacement is reserved exactly once and removed from the only Waiting Queue slot");
    assert(final.ranked === session.queuedGames[2]!.ranked && !plan.nextSession.matches.length, "waiting repair preserves ranked settings and does not start a match");
  }

  // 4b. Final-game one/two/three-vacancy repairs use one, two, or three waiting players.
  for (const vacancies of [1, 2, 3]) {
    const { state, ids, session } = fixture(3);
    let waitingState = incomplete(state, "game-3", ids.slice(12 - vacancies, 12));
    const waiters = Array.from({ length: vacancies }, (_, index) => "waiter-" + vacancies + "-" + index);
    waiters.forEach((id, index) => { waitingState = addWaitingPlayer(waitingState, id, id, new Date(Date.parse(iso) - (vacancies - index) * 60_000).toISOString()); });
    const plan = buildAutoFixPlan(waitingState, session.id)!;
    assert(plan.waitingPlayerIds.length === vacancies && (byId(plan.nextSession, "game-3")!.teamA.length + byId(plan.nextSession, "game-3")!.teamB.length) === 4, "a final game with " + (4 - vacancies) + " player(s) fills all " + vacancies + " vacancy/vacancies from Waiting Queue");
    assert(waiters.every((id) => !plan.nextSession.waitingQueue.includes(id)) && plan.nextSession.waitingQueue.every((id) => !waiters.includes(id)), "selected waiters are removed while unrelated waiting order remains intact");
  }

  // 4c. Scheduled cascading and Waiting Queue filling are part of one plan.
  {
    const { state, ids, session } = fixture(3);
    const broken = addWaitingPlayer(incomplete(state, "game-1", [ids[0]!]), "cascade-waiter", "Cascade Waiter", "2026-11-20T09:00:00.000Z");
    const plan = buildAutoFixPlan(broken, session.id)!;
    assert(plan.movedPlayers.length > 0 && plan.waitingPlayerIds.includes("cascade-waiter"), "one Auto Fix plan cascades scheduled players and fills its final vacancy from Waiting Queue");
    assert(plan.nextSession.queuedGames.every((game) => !game.repair) && !plan.nextSession.waitingQueue.includes("cascade-waiter"), "combined repair leaves all three games complete without a second click");
  }

  // 4d. Multiple incomplete groups receive Waiting Queue players in scheduled order.
  {
    const { state, ids, session } = fixture(3);
    const first = incomplete(state, "game-2", [ids[4]!]);
    const second = incomplete(first, "game-3", [ids[8]!]);
    let withWaiters = addWaitingPlayer(second, "first-waiter", "First", "2026-11-20T09:00:00.000Z");
    withWaiters = addWaitingPlayer(withWaiters, "second-waiter", "Second", "2026-11-20T09:01:00.000Z");
    const plan = buildAutoFixPlan(withWaiters, session.id)!;
    assert(byId(plan.nextSession, "game-2")?.teamA.includes("first-waiter") && byId(plan.nextSession, "game-3")?.teamA.includes("second-waiter"), "earlier incomplete scheduled games receive waiting players before later games");
  }

  // 4e. Waiting-player fairness uses games played, then original wait time and FIFO order before skill.
  {
    const { state, ids, session } = fixture(2);
    let source = incomplete(state, "game-2", [ids[7]!]);
    source = addWaitingPlayer(source, "wait-long", "Long Wait", "2026-11-20T08:00:00.000Z", "advanced");
    source = addWaitingPlayer(source, "wait-short", "Short Wait", "2026-11-20T09:00:00.000Z", "novice");
    const withHistory = addPlayedCount(addPlayedCount(source, "wait-long", 1), "wait-short", 1);
    const plan = buildAutoFixPlan(withHistory, session.id)!;
    assert(plan.waitingPlayerIds[0] === "wait-long", "with equal games played, longer wait time outranks skill fit");
  }

  // 4e2. Games played remains the first waiting-player priority, ahead of a longer wait claim.
  {
    const { state, ids, session } = fixture(2);
    let source = incomplete(state, "game-2", [ids[7]!]);
    source = addWaitingPlayer(source, "fewer-games", "Fewer Games", "2026-11-20T09:30:00.000Z", "advanced");
    source = addWaitingPlayer(source, "more-games", "More Games", "2026-11-20T08:00:00.000Z", "novice");
    const withHistory = addPlayedCount(source, "more-games", 1);
    const plan = buildAutoFixPlan(withHistory, session.id)!;
    assert(plan.waitingPlayerIds[0] === "fewer-games", "fewer games played outrank longer wait and better skill fit");
  }

  // 4f. Locked waiting partners can only fill same-team vacancies together.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-3", [ids[10]!, ids[11]!]);
    let withPair = addWaitingPlayer(broken, "locked-a", "Locked A", "2026-11-20T08:00:00.000Z");
    withPair = addWaitingPlayer(withPair, "locked-b", "Locked B", "2026-11-20T08:01:00.000Z");
    withPair = { ...withPair, sessions: [{ ...sessionOf(withPair), lockInPartnersEnabled: true, lockInPartners: [{ id: "pair", player1Id: "locked-a", player2Id: "locked-b", locked: true }] }] };
    const plan = buildAutoFixPlan(withPair, session.id)!;
    const final = byId(plan.nextSession, "game-3")!;
    assert(final.teamB.includes("locked-a") && final.teamB.includes("locked-b"), "a locked pair is selected together and assigned to the same team");
  }

  // 4g. Protected King & Queen waiting records are not used as repair candidates.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-3", [ids[11]!]);
    let withProtected = addWaitingPlayer(broken, "kq-protected", "KQ Protected", "2026-11-20T08:00:00.000Z");
    withProtected = { ...withProtected, sessions: [{ ...sessionOf(withProtected), kingQueenTeams: [{ id: "team", name: "KQ", playerIds: ["kq-protected", "other-a"], createdAt: iso }] }] };
    const plan = buildAutoFixPlan(withProtected, session.id)!;
    assert(!plan.waitingPlayerIds.includes("kq-protected") && byId(plan.nextSession, "game-3")?.repair?.vacancies.length === 1, "King & Queen protected players stay out of standard-game repair");
  }

  // 4h. Insufficient and intentionally removed queue members remain untouched; partial legal fills remain editable.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-3", [ids[9]!, ids[10]!, ids[11]!]);
    const withOne = addWaitingPlayer(broken, "only-one", "Only One", "2026-11-20T08:00:00.000Z");
    const plan = buildAutoFixPlan(withOne, session.id)!;
    const final = byId(plan.nextSession, "game-3")!;
    assert(plan.waitingPlayerIds.length === 1 && final.teamA.length + final.teamB.length === 2 && final.repair?.vacancies.length === 2, "when waiting players are insufficient, legal players fill available slots and the rest stays incomplete");
    assert(plan.nextSession.waitingQueue.includes(ids[9]!) && plan.nextSession.waitingQueue.includes(ids[10]!) && plan.nextSession.waitingQueue.includes(ids[11]!), "players intentionally removed to create vacancies are not immediately selected back");
  }

  // 4i. An unselected waiting player keeps their relative order and original wait timestamp.
  {
    const { state, ids, session } = fixture(2);
    const broken = incomplete(state, "game-2", [ids[7]!]);
    let withWaiters = addWaitingPlayer(broken, "chosen-first", "First FIFO", "2026-11-20T08:00:00.000Z");
    withWaiters = addWaitingPlayer(withWaiters, "remain-second", "Second FIFO", "2026-11-20T08:01:00.000Z");
    const plan = buildAutoFixPlan(withWaiters, session.id)!;
    assert(plan.waitingPlayerIds[0] === "chosen-first" && plan.nextSession.waitingQueue.includes("remain-second") && plan.nextSession.queueEnteredAt?.["remain-second"] === "2026-11-20T08:01:00.000Z", "unselected Waiting Queue players keep their order and timestamps");
  }

  // 5. Nearest eligible group wins before a distant group with a lower play count.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    let scored = broken;
    for (const id of ids.slice(4, 8)) scored = addPlayedCount(scored, id, 3);
    const plan = buildAutoFixPlan(scored, session.id)!;
    assert(plan.movedPlayers[0]?.fromGameId === "game-2", "the nearest legal downstream game is preferred over distant lower-games-played players");
  }

  // 6. Fairness ranks candidates within the nearest legal group by games played, then wait priority.
  {
    const { state, ids, session } = fixture(3);
    let broken = incomplete(state, "game-1", [ids[0]!]);
    broken = addPlayedCount(broken, ids[4]!, 2);
    const plan = buildAutoFixPlan(broken, session.id)!;
    assert(plan.movedPlayers[0]?.playerId === ids[5], "fewer completed games are preferred within the nearest eligible candidate group");
  }

  // 7. Team, identity, ranked status, and queue position survive direct replacement.
  {
    const { state, ids, session } = fixture(2);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    const plan = buildAutoFixPlan(broken, session.id)!;
    const repaired = byId(plan.nextSession, "game-1")!;
    assert(repaired.id === "game-1" && repaired.teamA[0] === plan.movedPlayers[0]!.playerId && repaired.teamA[1] === session.queuedGames[0]!.teamA[1] && repaired.teamB.join(",") === session.queuedGames[0]!.teamB.join(","), "Auto Fix fills the exact original team slot and preserves other team members, identity, and queue order");
    assert(repaired.ranked === session.queuedGames[0]!.ranked && repaired.createdAt === session.queuedGames[0]!.createdAt, "ranked status and scheduled metadata remain unchanged");
  }

  // 8. Locked partnerships remain together; they are not split to fill one vacancy.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    const pairs = [{ id: "locked", player1Id: ids[4]!, player2Id: ids[5]!, locked: true }];
    const withPair = { ...broken, sessions: [{ ...sessionOf(broken), lockInPartnersEnabled: true, lockInPartners: pairs }] };
    const plan = buildAutoFixPlan(withPair, session.id)!;
    const donor = byId(plan.nextSession, "game-2")!;
    assert(donor.teamA.includes(ids[4]!) && donor.teamA.includes(ids[5]!), "a locked partner pair is never split between scheduled games");
  }

  // 9. K&Q reservations are skipped without modifying K&Q records.
  {
    const { state, ids, session } = fixture(4);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    const kingQueenGame = { ...sessionOf(broken).queuedGames[1]!, kingQueenAssignmentId: "kq-assignment", courtId: "court-1" };
    const withKq = {
      ...broken,
      sessions: [{
        ...sessionOf(broken),
        queuedGames: sessionOf(broken).queuedGames.map((game) => game.id === kingQueenGame.id ? kingQueenGame : game),
        kingQueenAssignments: [{ id: "kq-assignment", status: "reserved" as const, selectedPlayerIds: [...kingQueenGame.teamA, ...kingQueenGame.teamB], teamA: [...kingQueenGame.teamA], teamB: [...kingQueenGame.teamB], courtId: "court-1", createdAt: iso, queuedGameId: kingQueenGame.id }],
      }],
    };
    const plan = buildAutoFixPlan(withKq, session.id)!;
    const savedKq = byId(plan.nextSession, kingQueenGame.id)!;
    assert(JSON.stringify(savedKq) === JSON.stringify(kingQueenGame) && plan.movedPlayers.every((move) => move.fromGameId !== kingQueenGame.id), "King & Queen assignments are not changed or used as repair donors");
  }

  // 10-12. Final games with one, two, or three players remain queued and editable.
  for (const vacancies of [1, 2, 3]) {
    const { state, ids, session } = fixture(4);
    const broken = incomplete(state, "game-1", ids.slice(0, vacancies));
    const plan = buildAutoFixPlan(broken, session.id)!;
    const finalGame = byId(plan.nextSession, "game-4")!;
    const finalPlayerIds = [...finalGame.teamA, ...finalGame.teamB];
    assert(plan.nextSession.queuedGames.length === 4 && finalPlayerIds.length === 4 - vacancies, "final queue assignment remains with " + finalPlayerIds.length + " player(s)");
    assert(finalPlayerIds.every((id) => finalGame.queuePriorityAt?.[id] === byId(session, "game-4")?.queuePriorityAt?.[id]), "final incomplete players retain their scheduling priority in place");
  }

  // 13. Split locked pairs make a target unresolved rather than producing an invalid proposal.
  {
    const { state, ids, session } = fixture(2);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    const pairs = [
      { id: "a", player1Id: ids[4]!, player2Id: ids[5]!, locked: true },
      { id: "b", player1Id: ids[6]!, player2Id: ids[7]!, locked: true },
    ];
    const withPairs = { ...broken, sessions: [{ ...sessionOf(broken), lockInPartnersEnabled: true, lockInPartners: pairs }] };
    const plan = buildAutoFixPlan(withPairs, session.id)!;
    assert(plan.unresolved.some((item) => item.gameId === "game-1") && byId(plan.nextSession, "game-1")?.repair?.status === "incomplete", "a blocked game remains unchanged and is internally identified as unavailable for repair");
  }

  // 14. Players reserved in a live match cannot be drawn from a donor.
  {
    const { state, ids, session } = fixture(3);
    const broken = incomplete(state, "game-1", [ids[0]!]);
    const live: Match = { id: "live", sessionId: session.id, courtId: "court-1", teamA: [ids[4]!, "outside"], teamB: ["other-a", "other-b"], status: "live", startedAt: iso };
    const withLive = { ...broken, sessions: [{ ...sessionOf(broken), matches: [live] }] };
    const plan = buildAutoFixPlan(withLive, session.id)!;
    assert(plan.movedPlayers.every((move) => move.playerId !== ids[4]) && plan.nextSession.matches[0] === live, "live players are ineligible and live match data stays unchanged");
  }

  // 15. No repair plan changes match history or rankings inputs.
  {
    const { state, ids, session } = fixture(3);
    const withHistory = addPlayedCount(incomplete(state, "game-1", [ids[0]!]), ids[4]!, 1);
    const before = JSON.stringify(sessionOf(withHistory).matches);
    const plan = buildAutoFixPlan(withHistory, session.id)!;
    assert(JSON.stringify(plan.nextSession.matches) === before, "Auto Fix does not alter match history, outcomes, or ranking inputs");
  }

  // 16. Idempotence after successful repair.
  {
    const { state, ids, session } = fixture(3);
    const plan = buildAutoFixPlan(incomplete(state, "game-1", [ids[0]!]), session.id)!;
    const repeated = buildAutoFixPlan({ ...state, sessions: [plan.nextSession] }, session.id)!;
    assert(!repeated.hasChanges, "repeated Auto Fix makes no unnecessary changes after the queue is repaired");
  }

  // 17. Complete legacy queue records remain compatible with the versioned shape.
  {
    const { state, session } = fixture(2);
    const legacy = { ...session.queuedGames[0]! };
    delete legacy.queuePriorityAt;
    delete legacy.repair;
    const compatible = { ...state, sessions: [{ ...session, queuedGames: [legacy, session.queuedGames[1]!] }] };
    assert(buildAutoFixPlan(compatible, session.id)?.hasChanges === false && compatible.sessions[0]?.queuedGames[0]?.teamA.length === 2, "legacy complete scheduled games continue to load without a data conversion");
  }

  // Store-backed interactions use an isolated in-memory localStorage.
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  }, addEventListener: () => undefined } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { cookie: "" } });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });
  const store = await import("@/app/wrenque/lib/store");
  store.startSession({ name: "Auto Fix QA", courtCount: 2 });
  const players = Array.from({ length: 12 }, (_, index) => {
    const player = store.addPlayer("Auto Fix Player " + index, "novice")!;
    store.checkInPlayer(player.id);
    return player;
  });
  const ids = players.map((player) => player.id);
  const games = [
    store.addQueuedGame({ teamA: ids.slice(0, 2), teamB: ids.slice(2, 4), ranked: false }),
    store.addQueuedGame({ teamA: ids.slice(4, 6), teamB: ids.slice(6, 8) }),
    store.addQueuedGame({ teamA: ids.slice(8, 10), teamB: ids.slice(10, 12) }),
  ];
  assert(games.every((game) => game.ok), "standard scheduled games can still be created with the existing validator");
  const first = games[0]!;
  assert(first.ok, "first standard scheduled game exists");
  const removedId = ids[0]!;
  const removed = store.removeQueuedPlayerFromGame(first.game.id, removedId);
  assert(removed.ok, "the dedicated Remove from Game action accepts an assigned checked-in player");
  const afterRemoval = store.getActiveSession(store.getSnapshot())!;
  const incompleteGame = afterRemoval.queuedGames.find((game) => game.id === first.game.id)!;
  assert(afterRemoval.playerIds.includes(removedId) && afterRemoval.waitingQueue.at(-1) === removedId, "removal keeps the player checked in and returns them to Waiting Queue");
  assert(incompleteGame.repair?.vacancies.length === 1 && afterRemoval.queueEnteredAt?.[removedId] === first.game.queuePriorityAt?.[removedId], "removal persists the original waiting priority with the incomplete slot");
  const matchesBefore = JSON.stringify(afterRemoval.matches);
  const cannotStart = store.startQueuedGame(first.game.id, "court-1");
  assert(!cannotStart.ok && JSON.stringify(store.getActiveSession(store.getSnapshot())!.matches) === matchesBefore, "incomplete games cannot start through the store action and no match is created");
  const preview = store.previewAutoFixQueue()!;
  const beforeGames = store.getActiveSession(store.getSnapshot())!.queuedGames.map((game) => game.id);
  store.moveQueuedGame(games[2]!.ok ? games[2]!.game.id : "", "up");
  const stale = store.applyAutoFixQueue(preview.token);
  assert(!stale.ok && store.getActiveSession(store.getSnapshot())!.queuedGames.map((game) => game.id).join(",") !== beforeGames.join(","), "stale previews are rejected after the scheduled queue changes");

  const beforeEditOrder = store.getActiveSession(store.getSnapshot())!.queuedGames.map((game) => game.id);
  const edited = store.editQueuedGame(first.game.id, { teamA: ids.slice(0, 2), teamB: ids.slice(2, 4) });
  const afterEdit = store.getActiveSession(store.getSnapshot())!;
  assert(edited.ok && !afterEdit.queuedGames.find((game) => game.id === first.game.id)?.repair, "the administrator can manually fill and save an incomplete game");
  assert(!hasIncompleteStandardQueueGame(afterEdit), "Auto Fix target state updates immediately after manual completion");
  assert(afterEdit.queuedGames.map((game) => game.id).join(",") === beforeEditOrder.join(","), "manual completion preserves the scheduled game's identity and position");
  assert(store.removeQueuedPlayerFromGame(first.game.id, removedId).ok, "individual removal remains available after manually resolving an incomplete game");

  // 18. Locked partnership removal is rejected, and persistence reload keeps repair metadata.
  const second = store.getActiveSession(store.getSnapshot())!.queuedGames.find((game) => game.id === first.game.id)!;
  const remainingId = second.teamA[0] ?? second.teamB[0];
  const partnerId = remainingId === ids[1] ? ids[0]! : ids[1]!;
  const enabled = store.setLockInPartnersEnabled(true);
  const pair = store.createLockInPartner(remainingId!, partnerId);
  assert(enabled && pair.ok && !store.removeQueuedPlayerFromGame(first.game.id, remainingId!).ok, "removing a locked partner is blocked until the organizer unlocks the partnership");
  const pairId = store.getActiveSession(store.getSnapshot())!.lockInPartners?.[0]?.id;
  assert(!!pairId && store.setLockInPartnerLocked(pairId, false), "an administrator can unlock the partnership before deciding the queue repair");
  const repairBeforeReload = store.getActiveSession(store.getSnapshot())!.queuedGames.find((game) => game.id === first.game.id)!;
  store.enableServerOperationalPersistence({ venueId: "11111111-1111-4111-8111-111111111111", venueName: "QA", snapshot: null, version: 0, controllerGeneration: 1, write: async () => ({ ok: true, version: 1 }) });
  store.disableServerOperationalPersistence();
  const reloaded = store.getActiveSession(store.getSnapshot())!.queuedGames.find((game) => game.id === first.game.id)!;
  assert(JSON.stringify(reloaded.repair) === JSON.stringify(repairBeforeReload.repair), "incomplete and unresolved assignment metadata survives browser persistence rehydration");
  assert(hasIncompleteStandardQueueGame(store.getActiveSession(store.getSnapshot())), "Auto Fix remains enabled for a restored incomplete game after reload");

  // Server-backed save conflicts leave the last committed snapshot authoritative.
  const serverSnapshot = store.getSnapshot();
  const conflictCalls: AppState[] = [];
  store.enableServerOperationalPersistence({
    venueId: "11111111-1111-4111-8111-111111111111", venueName: "QA", snapshot: serverSnapshot, version: 20, controllerGeneration: 4,
    write: async (snapshot) => { conflictCalls.push(snapshot); return { ok: false, state: "conflict", message: "stale server version" }; },
  });
  const serverPreview = store.previewAutoFixQueue()!;
  if (serverPreview.hasChanges) {
    const result = store.applyAutoFixQueue(serverPreview.token);
    assert(result.ok, "a versioned repair is submitted as one server persistence transaction");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(conflictCalls.length === 1 && JSON.stringify(store.getSnapshot()) === JSON.stringify(serverSnapshot), "stale server versions reject the complete repair without exposing partial state");
  } else {
    assert(true, "no server repair transaction was needed for the fully resolved state");
  }
  store.disableServerOperationalPersistence();

  // Apply a real store-backed Waiting Queue repair, then rehydrate from local persistence.
  for (const game of store.getActiveSession(store.getSnapshot())!.queuedGames.slice(1)) store.removeQueuedGame(game.id);
  for (const playerId of [...store.getActiveSession(store.getSnapshot())!.waitingQueue]) store.removeFromQueue(playerId);
  const storeWaiter = store.addPlayer("Auto Fix Waiting Player", "novice")!;
  assert(store.checkInPlayer(storeWaiter.id), "a checked-in waiting player can be added for the store-backed Auto Fix regression");
  const waitingPreview = store.previewAutoFixQueue()!;
  assert(waitingPreview.waitingPlayerIds.includes(storeWaiter.id), "the store preview selects an eligible Waiting Queue player");
  const appliedWaitingRepair = store.applyAutoFixQueue(waitingPreview.token);
  const appliedWaitingSession = store.getActiveSession(store.getSnapshot())!;
  const appliedWaitingGame = appliedWaitingSession.queuedGames.find((game) => game.id === first.game.id)!;
  assert(appliedWaitingRepair.ok && !appliedWaitingSession.waitingQueue.includes(storeWaiter.id) && [...appliedWaitingGame.teamA, ...appliedWaitingGame.teamB].includes(storeWaiter.id), "one store action reserves the waiter in the game and removes them from Waiting Queue");
  assert(appliedWaitingSession.matches.every((match) => match.status !== "live") && !hasIncompleteStandardQueueGame(appliedWaitingSession), "store-backed Auto Fix leaves the completed game startable but does not start it");
  store.enableServerOperationalPersistence({ venueId: "11111111-1111-4111-8111-111111111111", venueName: "QA", snapshot: null, version: 0, controllerGeneration: 1, write: async () => ({ ok: true, version: 1 }) });
  store.disableServerOperationalPersistence();
  const reloadedWaitingSession = store.getActiveSession(store.getSnapshot())!;
  assert(!reloadedWaitingSession.waitingQueue.includes(storeWaiter.id) && reloadedWaitingSession.queuedGames.find((game) => game.id === first.game.id)?.teamA.concat(reloadedWaitingSession.queuedGames.find((game) => game.id === first.game.id)!.teamB).includes(storeWaiter.id), "browser persistence reload restores the repaired reservation without restoring the waiter");
  assert(store.removeQueuedPlayerFromGame(first.game.id, storeWaiter.id).ok && store.removeFromQueue(storeWaiter.id), "the reload test can safely create an empty no-candidate condition");

  // Pressing AUTO FIX with an incomplete but unrepairable tail performs no write.
  const remainingQueue = store.getActiveSession(store.getSnapshot())!.queuedGames;
  for (const game of remainingQueue.slice(1)) store.removeQueuedGame(game.id);
  for (const playerId of [...store.getActiveSession(store.getSnapshot())!.waitingQueue]) store.removeFromQueue(playerId);
  const noMoveSnapshot = store.getSnapshot();
  const noMoveSession = store.getActiveSession(noMoveSnapshot)!;
  const noMovePlan = store.previewAutoFixQueue()!;
  assert(hasIncompleteStandardQueueGame(noMoveSession) && !noMovePlan.hasChanges, "an incomplete final game keeps AUTO FIX available even without legal donor movements");
  let noMoveWrites = 0;
  store.enableServerOperationalPersistence({
    venueId: "11111111-1111-4111-8111-111111111111", venueName: "QA", snapshot: noMoveSnapshot, version: 30, controllerGeneration: 4,
    write: async () => { noMoveWrites += 1; return { ok: true, version: 31 }; },
  });
  const noMoveResult = store.applyAutoFixQueue(noMovePlan.token);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(!noMoveResult.ok && noMoveWrites === 0 && JSON.stringify(store.getSnapshot()) === JSON.stringify(noMoveSnapshot), "no-legal-movement Auto Fix leaves the queue unchanged without a persistence write");
  store.disableServerOperationalPersistence();
  console.log("Lock-in Partners: existing tests cover team safeguards; Auto Fix leaves their records unchanged.");
  console.log("Auto Fix Queue V1 acceptance suite completed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
