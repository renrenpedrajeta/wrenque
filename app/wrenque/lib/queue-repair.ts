import type { AppState, QueuedGame, Session, SkillLevel } from "@/app/wrenque/lib/store";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";

export type RepairSlot = { team: "A" | "B"; index: 0 | 1 };
export type QueueRepairPreview = {
  token: string;
  hasChanges: boolean;
  repairedGameIds: string[];
  unresolved: Array<{ gameId: string; reason: string }>;
  movedPlayers: Array<{ playerId: string; fromGameId: string; toGameId: string }>;
  waitingPlayerIds: string[];
};
export type QueueRepairPlan = QueueRepairPreview & { nextSession: Session };

export function hasIncompleteStandardQueueGame(session: Session | undefined): boolean {
  return !!session?.queuedGames.some((game) => {
    if (game.kingQueenAssignmentId) return false;
    const assigned = [...game.teamA, ...game.teamB]
      .filter((id) => typeof id === "string" && id.trim().length > 0 && session.playerIds.includes(id));
    return new Set(assigned).size < 4;
  });
}

const SKILL_RANK: Record<SkillLevel, number> = {
  1: 0, 2: 1, 3: 2, 4: 3, 5: 4,
  beginner: 0, novice: 1, "high-novice": 2, "lower-intermediate": 3,
  "advanced-intermediate": 4, advanced: 5,
};

function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => JSON.stringify(key) + ":" + stable(item)).join(",") + "}";
  }
  return JSON.stringify(value);
}

function tokenFor(state: AppState, session: Session): string {
  return stable({ session, players: state.players.map(({ id, skillLevel }) => ({ id, skillLevel })) });
}
function gamePlayers(game: QueuedGame): string[] { return [...game.teamA, ...game.teamB].filter(Boolean); }
function slotsFor(game: QueuedGame): RepairSlot[] {
  const slots: RepairSlot[] = [];
  for (const team of ["A", "B"] as const) {
    const side = team === "A" ? game.teamA : game.teamB;
    for (const index of [0, 1] as const) if (!side[index]) slots.push({ team, index });
  }
  return slots;
}
function putAt(game: QueuedGame, slot: RepairSlot, playerId: string): QueuedGame {
  const key = slot.team === "A" ? "teamA" : "teamB";
  const side = [...game[key]];
  const vacancies = game.repair?.vacancies ?? [];
  const insertAt = [0, 1].filter((index) => index < slot.index && !vacancies.some((vacancy) => vacancy.team === slot.team && vacancy.index === index)).length;
  side.splice(Math.min(insertAt, side.length), 0, playerId);
  return {
    ...game,
    [key]: side,
    repair: game.repair ? { ...game.repair, vacancies: vacancies.filter((vacancy) => vacancy.team !== slot.team || vacancy.index !== slot.index) } : undefined,
  };
}
function removeAt(game: QueuedGame, playerId: string): { game: QueuedGame; slot: RepairSlot } | null {
  for (const team of ["A", "B"] as const) {
    const key = team === "A" ? "teamA" : "teamB";
    const side = [...game[key]];
    const arrayIndex = side.indexOf(playerId);
    if (arrayIndex < 0) continue;
    const vacancies = game.repair?.vacancies ?? [];
    const occupiedSlots = ([0, 1] as const).filter((index) => !vacancies.some((vacancy) => vacancy.team === team && vacancy.index === index));
    const slotIndex = occupiedSlots[arrayIndex];
    if (slotIndex === undefined) return null;
    side.splice(arrayIndex, 1);
    return { game: { ...game, [key]: side }, slot: { team, index: slotIndex } };
  }
  return null;
}
function completedGames(session: Session, playerId: string): number {
  return session.matches.filter((match) => match.status === "completed" && (match.teamA.includes(playerId) || match.teamB.includes(playerId))).length;
}
function priorityAt(game: QueuedGame, playerId: string): number {
  const raw = game.queuePriorityAt?.[playerId] ?? game.createdAt;
  const value = Date.parse(raw);
  return Number.isFinite(value) ? value : Date.parse(game.createdAt) || 0;
}
function skillCost(state: AppState, game: QueuedGame, slot: RepairSlot, playerId: string): number {
  const own = state.players.find((player) => player.id === playerId);
  if (!own) return Number.MAX_SAFE_INTEGER;
  const side = slot.team === "A" ? game.teamA : game.teamB;
  return side.reduce((total, id) => {
    const other = state.players.find((player) => player.id === id);
    return total + (other ? Math.abs(SKILL_RANK[own.skillLevel] - SKILL_RANK[other.skillLevel]) : 0);
  }, 0);
}
function combinations<T>(items: T[], count: number): T[][] {
  if (count === 0) return [[]];
  const result: T[][] = [];
  const walk = (start: number, current: T[]) => {
    if (current.length === count) { result.push([...current]); return; }
    for (let index = start; index <= items.length - (count - current.length); index++) walk(index + 1, [...current, items[index]!]);
  };
  walk(0, []);
  return result;
}
function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
}
function getRepair(game: QueuedGame): NonNullable<QueuedGame["repair"]> {
  return game.repair ?? { status: "incomplete", vacancies: slotsFor(game), removedPlayerIds: [] };
}
function isComplete(game: QueuedGame): boolean {
  return !game.repair && game.teamA.length === 2 && game.teamB.length === 2 && new Set(gamePlayers(game)).size === 4;
}

type FillChoice = { ids: string[]; slots: RepairSlot[]; games: number; wait: number; skill: number; tie: string };
function pickFill(state: AppState, session: Session, target: QueuedGame, donor: QueuedGame, protectedIds: Set<string>): FillChoice | null {
  const vacancies = getRepair(target).vacancies;
  const count = vacancies.length;
  if (!count) return null;
  const donorIds = gamePlayers(donor);
  const pairs = session.lockInPartnersEnabled === true ? (session.lockInPartners ?? []).filter((pair) => pair.locked) : [];
  const choices: FillChoice[] = [];
  for (const ids of combinations(donorIds, count)) {
    if (ids.some((id) => protectedIds.has(id))) continue;
    const assignedIds = new Set([...gamePlayers(target), ...ids]);
    let valid = true;
    for (const pair of pairs) {
      if (assignedIds.has(pair.player1Id) !== assignedIds.has(pair.player2Id)) { valid = false; break; }
    }
    if (!valid) continue;
    for (const assigned of permutations(ids)) {
      let assignmentValid = true;
      const sideById = new Map<string, "A" | "B">();
      target.teamA.forEach((id) => sideById.set(id, "A"));
      target.teamB.forEach((id) => sideById.set(id, "B"));
      assigned.forEach((id, index) => sideById.set(id, vacancies[index]!.team));
      for (const pair of pairs) {
        if (assignedIds.has(pair.player1Id) && assignedIds.has(pair.player2Id) && sideById.get(pair.player1Id) !== sideById.get(pair.player2Id)) { assignmentValid = false; break; }
      }
      if (!assignmentValid) continue;
      choices.push({
        ids: assigned, slots: vacancies,
        games: Math.max(...ids.map((id) => completedGames(session, id))),
        // A locked pair's priority is limited by the member with the newer wait claim.
        wait: Math.max(...ids.map((id) => priorityAt(donor, id))),
        skill: assigned.reduce((total, id, index) => total + skillCost(state, target, vacancies[index]!, id), 0),
        tie: assigned.join("\u0000"),
      });
    }
  }
  choices.sort((a, b) => a.games - b.games || a.wait - b.wait || a.skill - b.skill || a.ids.length - b.ids.length || a.tie.localeCompare(b.tie));
  return choices[0] ?? null;
}

type WaitingFillChoice = { ids: string[]; slots: RepairSlot[]; priorities: number[]; skill: number; tie: string };

function pickWaitingFill(
  state: AppState,
  session: Session,
  target: QueuedGame,
  candidates: string[],
  protectedIds: Set<string>,
  removedIds: Set<string>,
): WaitingFillChoice | null {
  const vacancies = getRepair(target).vacancies;
  const count = Math.min(vacancies.length, candidates.length);
  if (!count) return null;
  const partners = session.lockInPartnersEnabled === true ? (session.lockInPartners ?? []).filter((pair) => pair.locked) : [];
  const fairRank = new Map(eligibleFairnessOrder(state, session).map((id, index) => [id, index]));
  const eligible = candidates.filter((id) => !protectedIds.has(id) && !removedIds.has(id));
  const choices: WaitingFillChoice[] = [];
  // Prefer filling as many open positions as possible, while allowing a legal
  // locked pair to occupy two same-team vacancies even when a higher-ranked
  // singleton cannot be used without splitting that pair.
  for (let fillCount = count; fillCount > 0 && choices.length === 0; fillCount--) {
    for (const ids of combinations(eligible, fillCount)) {
      const assigned = new Set([...gamePlayers(target), ...ids]);
      let valid = true;
      for (const pair of partners) {
        if (assigned.has(pair.player1Id) !== assigned.has(pair.player2Id)) { valid = false; break; }
      }
      if (!valid) continue;
      for (const slots of combinations(vacancies, fillCount)) {
        for (const order of permutations(ids)) {
          const sides = new Map<string, "A" | "B">();
          target.teamA.forEach((id) => sides.set(id, "A"));
          target.teamB.forEach((id) => sides.set(id, "B"));
          order.forEach((id, index) => sides.set(id, slots[index]!.team));
          if (partners.some((pair) => assigned.has(pair.player1Id) && assigned.has(pair.player2Id) && sides.get(pair.player1Id) !== sides.get(pair.player2Id))) continue;
          const priorities = order.map((id) => fairRank.get(id) ?? Number.MAX_SAFE_INTEGER).sort((a, b) => a - b);
          const skill = order.reduce((total, id, index) => total + skillCost(state, target, slots[index]!, id), 0);
          choices.push({ ids: order, slots, priorities, skill, tie: [...order].sort().join("\u0000") });
        }
      }
    }
    if (choices.length) break;
  }
  choices.sort((a, b) => {
    // Fairness and current FIFO order decide first; skill balancing is only a
    // secondary preference among equally ranked eligible groups.
    for (let i = 0; i < Math.max(a.priorities.length, b.priorities.length); i++) {
      const difference = (a.priorities[i] ?? Number.MAX_SAFE_INTEGER) - (b.priorities[i] ?? Number.MAX_SAFE_INTEGER);
      if (difference) return difference;
    }
    return a.skill - b.skill || a.tie.localeCompare(b.tie);
  });
  return choices[0] ?? null;
}

function eligibleFairnessOrder(state: AppState, session: Session): string[] {
  const queueIndex = new Map(session.waitingQueue.map((id, index) => [id, index]));
  return [...new Set(session.waitingQueue)].sort((left, right) => {
    const games = getGamesPlayedForPlayer(state, session.id, left) - getGamesPlayedForPlayer(state, session.id, right);
    if (games) return games;
    const leftTime = Date.parse(session.queueEnteredAt?.[left] ?? "") || Number.MAX_SAFE_INTEGER;
    const rightTime = Date.parse(session.queueEnteredAt?.[right] ?? "") || Number.MAX_SAFE_INTEGER;
    if (leftTime !== rightTime) return leftTime - rightTime;
    const order = (queueIndex.get(left) ?? Number.MAX_SAFE_INTEGER) - (queueIndex.get(right) ?? Number.MAX_SAFE_INTEGER);
    if (order) return order;
    return (state.players.find((player) => player.id === left)?.name ?? left).localeCompare(state.players.find((player) => player.id === right)?.name ?? right);
  });
}
function setRepair(game: QueuedGame, status: "incomplete" | "unresolved", vacancies: RepairSlot[], reason?: string): QueuedGame {
  return { ...game, repair: {
    status, vacancies,
    removedPlayerIds: game.repair?.removedPlayerIds ?? [],
    autoFixExcludedPlayerIds: game.repair?.autoFixExcludedPlayerIds,
    reason,
  } };
}

export function buildAutoFixPlan(state: AppState, sessionId: string): QueueRepairPlan | null {
  const session = state.sessions.find((item) => item.id === sessionId && item.status === "active");
  if (!session) return null;
  const token = tokenFor(state, session);
  const games = session.queuedGames.map((game) => structuredClone(game));
  const repairedGameIds: string[] = [];
  const unresolved: QueueRepairPreview["unresolved"] = [];
  const movedPlayers: QueueRepairPreview["movedPlayers"] = [];
  const waitingPlayerIds: string[] = [];
  const processed = new Set<string>();
  const live = new Set(session.matches.filter((match) => match.status === "live").flatMap((match) => [...match.teamA, ...match.teamB]));
  const protectedIds = new Set<string>([
    ...(session.kingQueenTeams ?? []).filter((team) => !team.archivedAt).flatMap((team) => team.playerIds),
    ...(session.kingQueenAssignments ?? []).filter((assignment) => ["proposed", "failed", "reserved", "playing"].includes(assignment.status)).flatMap((assignment) => assignment.selectedPlayerIds),
  ]);
  const lockedPairs = session.lockInPartnersEnabled === true ? (session.lockInPartners ?? []).filter((pair) => pair.locked) : [];
  // A person explicitly returned to the Waiting Queue by a removal action
  // cannot be immediately selected back into a game during this same repair.
  const intentionallyRemovedIds = new Set(session.queuedGames.flatMap((game) => [
    ...(game.repair?.removedPlayerIds ?? []), ...(game.repair?.autoFixExcludedPlayerIds ?? []),
  ]));
  let madeProgress = false;

  for (let queueIndex = 0; queueIndex < games.length; queueIndex++) {
    let targetIndex = queueIndex;
    let target = games[targetIndex]!;
    if (processed.has(target.id) || isComplete(target) || target.kingQueenAssignmentId) continue;
    if (!target.repair) target = setRepair(target, "incomplete", slotsFor(target));
    while (!isComplete(target)) {
      const vacancies = getRepair(target).vacancies;
      if (!vacancies.length) break;
      let donorIndex = -1;
      let choice: FillChoice | null = null;
      for (let candidateIndex = targetIndex + 1; candidateIndex < games.length; candidateIndex++) {
        const donor = games[candidateIndex]!;
        if (!isComplete(donor) || donor.kingQueenAssignmentId) continue;
        if (gamePlayers(donor).some((id) => !session.playerIds.includes(id) || live.has(id))) continue;
        const candidateChoice = pickFill(state, session, target, donor, protectedIds);
        if (candidateChoice) { donorIndex = candidateIndex; choice = candidateChoice; break; }
      }

      if (donorIndex < 0 || !choice) {
        const splitPair = lockedPairs.some((pair) => gamePlayers(target).includes(pair.player1Id) !== gamePlayers(target).includes(pair.player2Id));
        const reason = splitPair
          ? "A locked partnership is split across assignments; unlock or resolve it before repairing this game."
          : "No legal player group is available in a later scheduled game without breaking queue order, eligibility, or partnership rules.";
        // Keep every final/blocked incomplete game in its existing queue slot.
        // The organizer can resolve it manually; Auto Fix never dissolves an
        // assignment or sends its remaining players back to the main queue.
        games[targetIndex] = setRepair(target, "unresolved", vacancies, reason);
        unresolved.push({ gameId: target.id, reason });
        processed.add(target.id);
        break;
      }

      let filled = target;
      const targetPriority = { ...(filled.queuePriorityAt ?? {}) };
      choice.ids.forEach((id, index) => { filled = putAt(filled, choice!.slots[index]!, id); });
      choice.ids.forEach((id) => { const donorGame = games[donorIndex]!; targetPriority[id] = donorGame.queuePriorityAt?.[id] ?? donorGame.createdAt; });
      filled.queuePriorityAt = targetPriority;
      delete filled.repair;
      const donor = games[donorIndex]!;
      let nextDonor = donor;
      const donorVacancies: RepairSlot[] = [];
      for (const id of choice.ids) {
        const removed = removeAt(nextDonor, id);
        if (!removed) continue;
        nextDonor = removed.game;
        donorVacancies.push(removed.slot);
        nextDonor = setRepair(nextDonor, "incomplete", [...donorVacancies]);
        movedPlayers.push({ playerId: id, fromGameId: donor.id, toGameId: target.id });
      }
      if (nextDonor.queuePriorityAt) {
        const donorPriority = { ...nextDonor.queuePriorityAt };
        choice.ids.forEach((id) => { delete donorPriority[id]; });
        nextDonor.queuePriorityAt = donorPriority;
      }
      nextDonor = setRepair(nextDonor, "incomplete", donorVacancies);
      games[targetIndex] = filled;
      games[donorIndex] = nextDonor;
      repairedGameIds.push(target.id);
      madeProgress = true;
      processed.add(target.id);
      targetIndex = donorIndex;
      target = nextDonor;
    }
  }

  // Phase B: after scheduled-game cascading is complete, fill the remaining
  // vacancies from the shared Waiting Queue. The planner builds the entire
  // operation before the store commits, so queue membership and reservations
  // are persisted atomically by the existing commit path.
  const assignedElsewhere = new Set(games.flatMap((game) => gamePlayers(game)));
  const playingIds = new Set(session.matches.filter((match) => match.status === "live").flatMap((match) => [...match.teamA, ...match.teamB]));
  const alreadyReservedIds = new Set<string>([
    ...assignedElsewhere,
    ...playingIds,
    ...(session.kingQueenTeams ?? []).filter((team) => !team.archivedAt).flatMap((team) => team.playerIds),
    ...(session.kingQueenAssignments ?? []).filter((assignment) => ["proposed", "failed", "reserved", "playing"].includes(assignment.status)).flatMap((assignment) => assignment.selectedPlayerIds),
  ]);
  const waitingIds = [...new Set(session.waitingQueue)].filter((id) =>
    session.playerIds.includes(id) && state.players.some((player) => player.id === id) &&
    !alreadyReservedIds.has(id) && !intentionallyRemovedIds.has(id),
  );
  const selectedWaiting = new Set<string>();
  for (let index = 0; index < games.length; index++) {
    let target = games[index]!;
    if (isComplete(target) || target.kingQueenAssignmentId) continue;
    if (!target.repair) target = setRepair(target, "incomplete", slotsFor(target));
    const candidates = waitingIds.filter((id) => !selectedWaiting.has(id));
    const choice = pickWaitingFill(state, session, target, candidates, alreadyReservedIds, intentionallyRemovedIds);
    if (!choice) continue;
    choice.ids.forEach((id, slotIndex) => {
      target = putAt(target, choice.slots[slotIndex]!, id);
      selectedWaiting.add(id);
      waitingPlayerIds.push(id);
      target = { ...target, queuePriorityAt: { ...(target.queuePriorityAt ?? {}), [id]: session.queueEnteredAt?.[id] ?? target.createdAt } };
    });
    if (getRepair(target).vacancies.length === 0 && target.teamA.length === 2 && target.teamB.length === 2 && new Set(gamePlayers(target)).size === 4) {
      delete target.repair;
    } else {
      target = setRepair(target, "incomplete", getRepair(target).vacancies);
    }
    games[index] = target;
    repairedGameIds.push(target.id);
    for (const id of choice.ids) alreadyReservedIds.add(id);
    madeProgress = true;
  }

  const removedWaiting = new Set(waitingPlayerIds);
  const nextWaitingQueue = session.waitingQueue.filter((id) => !removedWaiting.has(id));
  const nextQueueEnteredAt = { ...(session.queueEnteredAt ?? {}) };
  waitingPlayerIds.forEach((id) => { delete nextQueueEnteredAt[id]; });
  unresolved.length = 0;
  for (const game of games) {
    if (game.repair && !game.kingQueenAssignmentId) {
      const reason = game.repair.reason ?? "No legal scheduled-game or Waiting Queue assignment is available without breaking eligibility or partnership rules.";
      unresolved.push({ gameId: game.id, reason });
      const unresolvedGame = setRepair(game, "unresolved", game.repair.vacancies, reason);
      unresolvedGame.repair!.autoFixExcludedPlayerIds = [...new Set([...(unresolvedGame.repair!.autoFixExcludedPlayerIds ?? []), ...intentionallyRemovedIds])];
      games[games.findIndex((item) => item.id === game.id)] = unresolvedGame;
    }
  }

  if (!madeProgress) return { token, hasChanges: false, repairedGameIds: [], unresolved, movedPlayers: [], waitingPlayerIds: [], nextSession: session };
  return {
    token, hasChanges: true, repairedGameIds: [...new Set(repairedGameIds)], unresolved,
    movedPlayers, waitingPlayerIds,
    nextSession: { ...session, queuedGames: games, waitingQueue: nextWaitingQueue, queueEnteredAt: nextQueueEnteredAt },
  };
}

export function createIncompleteGame(game: QueuedGame, playerId: string): QueuedGame | null {
  if (game.kingQueenAssignmentId) return null;
  const current = game.repair ? game : setRepair(game, "incomplete", slotsFor(game));
  const removed = removeAt(current, playerId);
  if (!removed) return null;
  const vacancies = [...getRepair(current).vacancies, removed.slot].sort((a, b) => a.team.localeCompare(b.team) || a.index - b.index);
  return {
    ...removed.game,
    repair: {
      status: "incomplete", vacancies,
      removedPlayerIds: [...new Set([...getRepair(current).removedPlayerIds, playerId])],
      reason: undefined,
    },
  };
}

export function getIncompleteScheduledGames(session: Session | undefined): QueuedGame[] {
  return session?.queuedGames.filter((game) => !game.kingQueenAssignmentId && !!game.repair) ?? [];
}
