/* ==========================================================================
   WrenQueue Auto Fill matchmaking (Prompt 1).
   ========================================================================== */

import { getKingQueenTeamPlayerIds, getPendingKingQueenPlayerIds, validateLockedPartnerTeams, type AppState, type LockInPartner, type Player, type Session } from "@/app/wrenque/lib/store";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";
import { baseStrengthForSkill, skillTierFor, type SkillTier } from "@/app/wrenque/lib/skill";

export type AutoFillFilters = Record<SkillTier, boolean> & { ranked: boolean };

export type AutoFillProposal = {
  teamA: string[];
  teamB: string[];
  ranked: boolean;
};

type ScoredCandidate = {
  player: Player;
  gamesPlayed: number;
  waitMs: number;
  strength: number;
};

/* King & Queen chooses its FIFO four before this function is called. Reuse the
   existing split scoring (strength and partner/opponent history) without
   changing Auto Fill's separate player-selection behavior. */
export function balanceSelectedPlayers(
  state: AppState,
  session: Session,
  selectedPlayerIds: string[],
): { teamA: string[]; teamB: string[] } | null {
  if (selectedPlayerIds.length !== 4 || new Set(selectedPlayerIds).size !== 4) return null;
  if (selectedPlayerIds.some((id) => !session.playerIds.includes(id))) return null;
  const players = selectedPlayerIds
    .map((id) => state.players.find((player) => player.id === id))
    .filter((player): player is Player => player !== undefined);
  if (players.length !== 4) return null;
  const { teammateCount, opponentCount } = getHistory(session);
  return findBestMatch(
    players,
    state,
    session,
    teammateCount,
    opponentCount,
    true,
  );
}

export function isPlayerTierEnabled(player: Player, filters: AutoFillFilters): boolean {
  return filters[skillTierFor(player.skillLevel)];
}

/* Compute a refined strength estimate from completed matches in current session */
export function getStrengthEstimate(
  state: AppState,
  session: Session,
  playerId: string,
): number {
  // Base strength from the player's saved skill level. Legacy numeric values
  // keep their original estimates; the six new levels are strictly ordered.
  const player = state.players.find((p) => p.id === playerId);
  const base = player ? baseStrengthForSkill(player.skillLevel) : 3;
  // Refine with session results
  let wins = 0;
  let losses = 0;
  for (const match of session.matches) {
    if (match.status !== "completed") continue;
    if (!(match.winner === "A" || match.winner === "B")) continue;
    const inA = match.teamA.includes(playerId);
    const inB = match.teamB.includes(playerId);
    if (!inA && !inB) continue;
    if ((match.winner === "A" && inA) || (match.winner === "B" && inB)) {
      wins++;
    } else {
      losses++;
    }
  }
  const games = wins + losses;
  if (games === 0) return base;
  // Small adjustment based on recent results
  const winRateAdj = (wins / games - 0.5) * 1.5;
  return base + winRateAdj;
}

function getPairKey(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return x + "|" + y;
}

type Teams = { teamA: string[]; teamB: string[] };

function partnershipKey(team: string[]): string {
  return JSON.stringify(team[0]! < team[1]! ? team : [team[1], team[0]]);
}

export function sessionPartnerships(session: Session): Map<string, number> {
  const counts = new Map<string, number>();
  const record = ({ teamA, teamB }: Teams) => {
    for (const team of [teamA, teamB]) {
      if (team.length !== 2 || team[0] === team[1]) continue;
      const key = partnershipKey(team);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  };
  // Starting a queued game removes it in the same store transition.
  for (const game of session.queuedGames) record(game);
  for (const match of session.matches) {
    if (match.status === "live" || (match.status === "completed" && (match.winner === "A" || match.winner === "B"))) record(match);
  }
  return counts;
}

function comparePartnerships(a: Teams, b: Teams, counts?: Map<string, number>): number {
  if (!counts?.size) return 0;
  const uses = (team: string[]) => counts.get(partnershipKey(team)) ?? 0;
  const a1 = uses(a.teamA), a2 = uses(a.teamB);
  const b1 = uses(b.teamA), b2 = uses(b.teamB);
  return a1 + a2 - b1 - b2 || Math.max(a1, a2) - Math.max(b1, b2);
}

function getHistory(
  session: Session,
): {
  teammateCount: Map<string, number>;
  opponentCount: Map<string, number>;
} {
  const teammateCount = new Map<string, number>();
  const opponentCount = new Map<string, number>();
  for (const match of session.matches) {
    if (match.status !== "completed") continue;
    if (!(match.winner === "A" || match.winner === "B")) continue;
    // team A
    const a1 = match.teamA[0],
      a2 = match.teamA[1];
    const b1 = match.teamB[0],
      b2 = match.teamB[1];
    if (a1 && a2) teammateCount.set(getPairKey(a1, a2), (teammateCount.get(getPairKey(a1, a2)) || 0) + 1);
    if (b1 && b2) teammateCount.set(getPairKey(b1, b2), (teammateCount.get(getPairKey(b1, b2)) || 0) + 1);
    // opponents
    for (const ta of match.teamA) {
      for (const tb of match.teamB) {
        opponentCount.set(getPairKey(ta, tb), (opponentCount.get(getPairKey(ta, tb)) || 0) + 1);
      }
    }
  }
  return { teammateCount, opponentCount };
}

function getEligiblePlayers(
  state: AppState,
  session: Session,
  filters: AutoFillFilters,
  excludeQueuedGameId?: string,
): Player[] {
  const playing = new Set<string>();
  for (const m of session.matches) {
    if (m.status === "live") {
      m.teamA.forEach((p) => playing.add(p));
      m.teamB.forEach((p) => playing.add(p));
    }
  }
  const reserved = new Set<string>();
  for (const q of session.queuedGames) {
    if (excludeQueuedGameId && q.id === excludeQueuedGameId) continue;
    q.teamA.forEach((p) => reserved.add(p));
    q.teamB.forEach((p) => reserved.add(p));
  }
  const protectedPlayers = new Set([...getKingQueenTeamPlayerIds(session), ...getPendingKingQueenPlayerIds(session)]);
  // Get checked in players
  const eligible: Player[] = [];
  for (const pid of session.playerIds) {
    if (playing.has(pid)) continue;
    if (reserved.has(pid) || protectedPlayers.has(pid)) continue;
    const p = state.players.find((pl) => pl.id === pid);
    if (!p) continue;
    if (!isPlayerTierEnabled(p, filters)) continue;
    eligible.push(p);
  }
  return eligible;
}

export function generateAutoFill(
  state: AppState,
  session: Session,
  filters: AutoFillFilters,
): AutoFillProposal | { error: string } {
  const enabledEligible = getEligiblePlayers(state, session, filters);
  const enabledProposal = findAutoFillProposal(state, session, enabledEligible, filters);
  if (enabledProposal) return enabledProposal;

  // Expand only when the selected tiers cannot produce a legal match. This
  // includes cases where a locked partner is unavailable under the filters.
  const allTiers: AutoFillFilters = {
    beginner: true,
    novice: true,
    "high-novice": true,
    "lower-intermediate": true,
    "advanced-intermediate": true,
    advanced: true,
    ranked: filters.ranked,
  };
  const allEligible = getEligiblePlayers(state, session, allTiers);
  const expandedProposal = findAutoFillProposal(state, session, allEligible, filters);
  if (expandedProposal) return expandedProposal;
  if (allEligible.length < 4) {
    return { error: "Not enough eligible players to auto-fill (need at least 4)." };
  }
  if (session.lockInPartnersEnabled === true && (session.lockInPartners ?? []).some((pair) => pair.locked)) {
    return { error: "No valid four-player match is available without separating locked partners." };
  }
  return { error: "No valid four-player match is available." };
}

function findAutoFillProposal(
  state: AppState,
  session: Session,
  eligible: Player[],
  filters: AutoFillFilters,
): AutoFillProposal | null {
  if (eligible.length < 4) return null;
  const { teammateCount, opponentCount } = getHistory(session);
  const partnerships = session.socialMixerEnabled && !session.tournament ? sessionPartnerships(session) : undefined;
  const now = Date.now();
  const scored: ScoredCandidate[] = eligible.map((p) => ({
    player: p,
    gamesPlayed: getGamesPlayedForPlayer(state, session.id, String(p.id)),
    waitMs: session.queueEnteredAt?.[String(p.id)] ? Math.max(0, now - Date.parse(session.queueEnteredAt[String(p.id)]!)) : 0,
    strength: getStrengthEstimate(state, session, String(p.id)),
  }));
  const scoreById = new Map(scored.map((item) => [item.player.id, item]));
  const lockedPairs = session.lockInPartnersEnabled === true
    ? (session.lockInPartners ?? []).filter((pair) => pair.locked)
    : [];
  for (const pair of session.lockInPartnersEnabled === true ? session.lockInPartners ?? [] : []) {
    if (!pair.locked) continue;
    const first = scoreById.get(pair.player1Id), second = scoreById.get(pair.player2Id);
    if (first && second) {
      const gamesPlayed = Math.max(first.gamesPlayed, second.gamesPlayed);
      const waitMs = Math.min(first.waitMs, second.waitMs);
      first.gamesPlayed = gamesPlayed; second.gamesPlayed = gamesPlayed;
      first.waitMs = waitMs; second.waitMs = waitMs;
    }
  }
  // Sort by fewer games played asc, longer wait time desc
  scored.sort((a, b) => {
    if (a.gamesPlayed !== b.gamesPlayed) return a.gamesPlayed - b.gamesPlayed;
    if (b.waitMs !== a.waitMs) return b.waitMs - a.waitMs;
    return a.player.name.localeCompare(b.player.name);
  });
  const pool = buildBoundedCandidatePool(scored, lockedPairs);
  if (pool.length < 4) return null;
  if (
    session.winnersVsLosersEnabled === true &&
    pool.some((player) => getAdjustedSessionWinRate(session, player.id) !== undefined)
  ) {
    const performanceAware = findBestWinnersVsLosersMatch(
      pool,
      state,
      session,
      teammateCount,
      opponentCount,
      scored,
      partnerships,
    );
    if (performanceAware) return { ...performanceAware, ranked: filters.ranked };
  }
  // Try combinations to find best balanced team assignment
  // Generate combinations of 4 from pool
  const best = findBestMatch(pool, state, session, teammateCount, opponentCount, false, partnerships, scoreById);
  if (!best) {
    if (lockedPairs.length) return null;
    // fallback: just take first 4 in priority order
    const chosen = scored.slice(0, 4).map((s) => s.player.id);
    // assign teams to balance
    const teamA = [chosen[0]!, chosen[2]!];
    const teamB = [chosen[1]!, chosen[3]!];
    return { teamA, teamB, ranked: filters.ranked };
  }
  return { ...best, ranked: filters.ranked };
}

function buildBoundedCandidatePool(scored: ScoredCandidate[], lockedPairs: LockInPartner[]): Player[] {
  const byId = new Map(scored.map((candidate) => [candidate.player.id, candidate]));
  const partnerById = new Map<string, string>();
  for (const pair of lockedPairs) {
    partnerById.set(pair.player1Id, pair.player2Id);
    partnerById.set(pair.player2Id, pair.player1Id);
  }
  const visited = new Set<string>();
  const selected: Player[] = [];
  for (const candidate of scored) {
    const id = candidate.player.id;
    if (visited.has(id)) continue;
    const partnerId = partnerById.get(id);
    if (partnerId) {
      visited.add(id);
      visited.add(partnerId);
      const partner = byId.get(partnerId);
      // A locked partnership is eligible only as a complete two-player unit.
      if (!partner) continue;
      if (selected.length + 2 > 12) continue;
      selected.push(candidate.player, partner.player);
      continue;
    }
    visited.add(id);
    if (selected.length < 12) selected.push(candidate.player);
  }
  return selected;
}

/* A derived signal used only by Winners vs. Losers candidate-group comparison.
   The symmetric Beta(1,1) prior is the approved smoothing approach. A player
   with no valid result remains unknown instead of receiving a synthetic rate. */
export function getAdjustedSessionWinRate(
  session: Session,
  playerId: string,
): number | undefined {
  let wins = 0;
  let completedMatches = 0;
  for (const match of session.matches) {
    if (match.status !== "completed" || (match.winner !== "A" && match.winner !== "B")) continue;
    const inA = match.teamA.includes(playerId);
    const inB = match.teamB.includes(playerId);
    if (!inA && !inB) continue;
    completedMatches++;
    if ((match.winner === "A" && inA) || (match.winner === "B" && inB)) wins++;
  }
  if (completedMatches === 0) return undefined;
  return (wins + 1) / (completedMatches + 2);
}

type CandidateGroup = {
  teamA: string[];
  teamB: string[];
  playerIds: string[];
  teamScore: number;
  knownHistoryCount: number;
  performanceSpread?: number;
};

/* Winners vs. Losers is confined to standard Auto Fill. It compares groups
   only after fairness and the existing team score tie, so performance cannot
   displace a fairer group or weaken the existing skill/repetition safeguards.
   The shared balanceSelectedPlayers/K&Q path continues to use findBestMatch. */
function findBestWinnersVsLosersMatch(
  pool: Player[],
  state: AppState,
  session: Session,
  teammateCount: Map<string, number>,
  opponentCount: Map<string, number>,
  scored: ScoredCandidate[],
  partnerships?: Map<string, number>,
): { teamA: string[]; teamB: string[] } | null {
  const ids = pool.map((player) => player.id);
  if (ids.length < 4) return null;
  const priorities = new Map(scored.map((item) => [item.player.id, item]));
  let best: CandidateGroup | null = null;

  for (const four of combinations(ids, 4)) {
    const p1 = four[0]!;
    const p2 = four[1]!;
    const p3 = four[2]!;
    const p4 = four[3]!;
    const splits = [
      { teamA: [p1, p2], teamB: [p3, p4] },
      { teamA: [p1, p3], teamB: [p2, p4] },
      { teamA: [p1, p4], teamB: [p2, p3] },
    ];
    const legalSplits = splits.filter((split) => !validateLockedPartnerTeams(session, split.teamA, split.teamB));
    if (!legalSplits.length) continue;
    let bestSplit = legalSplits[0]!;
    let bestTeamScore = evaluateSplit(bestSplit, state, session, teammateCount, opponentCount);
    for (const split of legalSplits.slice(1)) {
      const score = evaluateSplit(split, state, session, teammateCount, opponentCount);
      if (score < bestTeamScore || (score === bestTeamScore && comparePartnerships(split, bestSplit, partnerships) < 0)) {
        bestSplit = split;
        bestTeamScore = score;
      }
    }
    const performance = getGroupPerformanceSpread(session, four);
    const candidate: CandidateGroup = {
      teamA: bestSplit.teamA,
      teamB: bestSplit.teamB,
      playerIds: four,
      teamScore: bestTeamScore,
      knownHistoryCount: performance.knownHistoryCount,
      performanceSpread: performance.spread,
    };
    if (isBetterWinnersVsLosersGroup(candidate, best, priorities, partnerships)) best = candidate;
  }
  return best ? { teamA: best.teamA, teamB: best.teamB } : null;
}

function getGroupPerformanceSpread(
  session: Session,
  playerIds: string[],
): { knownHistoryCount: number; spread?: number } {
  const rates = playerIds
    .map((playerId) => getAdjustedSessionWinRate(session, playerId))
    .filter((rate): rate is number => rate !== undefined);
  let squaredDifferenceSum = 0;
  let pairCount = 0;
  for (let left = 0; left < rates.length; left++) {
    for (let right = left + 1; right < rates.length; right++) {
      const difference = rates[left]! - rates[right]!;
      squaredDifferenceSum += difference * difference;
      pairCount++;
    }
  }
  return {
    knownHistoryCount: rates.length,
    spread: pairCount === 0 ? undefined : squaredDifferenceSum / pairCount,
  };
}

function compareGroupFairness(
  leftIds: string[],
  rightIds: string[],
  priorities: Map<string, ScoredCandidate>,
): number {
  const order = (ids: string[]) => ids
    .map((id) => priorities.get(id)!)
    .sort((left, right) => left.gamesPlayed - right.gamesPlayed || right.waitMs - left.waitMs);
  const left = order(leftIds);
  const right = order(rightIds);
  for (let index = 0; index < left.length; index++) {
    if (left[index]!.gamesPlayed !== right[index]!.gamesPlayed) {
      return left[index]!.gamesPlayed - right[index]!.gamesPlayed;
    }
    if (left[index]!.waitMs !== right[index]!.waitMs) {
      return right[index]!.waitMs - left[index]!.waitMs;
    }
  }
  return 0;
}

function isBetterWinnersVsLosersGroup(
  candidate: CandidateGroup,
  current: CandidateGroup | null,
  priorities: Map<string, ScoredCandidate>,
  partnerships?: Map<string, number>,
): boolean {
  if (!current) return true;
  const fairness = compareGroupFairness(candidate.playerIds, current.playerIds, priorities);
  if (fairness !== 0) return fairness < 0;
  if (candidate.teamScore !== current.teamScore) return candidate.teamScore < current.teamScore;
  /* Compare only groups with the same number of known results. This keeps an
     unknown rate from being interpreted as a perfect match or making a group
     score look better simply because it has fewer measured pairs. */
  if (
    candidate.knownHistoryCount >= 2 &&
    candidate.knownHistoryCount === current.knownHistoryCount &&
    candidate.performanceSpread !== undefined &&
    current.performanceSpread !== undefined &&
    candidate.performanceSpread !== current.performanceSpread
  ) {
    return candidate.performanceSpread < current.performanceSpread;
  }
  return comparePartnerships(candidate, current, partnerships) < 0;
}

function findBestMatch(
  pool: Player[],
  state: AppState,
  session: Session,
  teammateCount: Map<string, number>,
  opponentCount: Map<string, number>,
  ignoreLockedPartners = false,
  partnerships?: Map<string, number>,
  priorities?: Map<string, ScoredCandidate>,
): { teamA: string[]; teamB: string[] } | null {
  const ids = pool.map((p) => p.id);
  if (ids.length < 4) return null;
  let bestScore = Infinity;
  let bestGap = Infinity;
  let bestFour: string[] | undefined;
  let best: { teamA: string[]; teamB: string[] } | null = null;
  const strength = (id: string) => priorities?.get(id)?.strength ?? getStrengthEstimate(state, session, id);
  const firstPriority = priorities?.get(ids[0]!);
  const compareWait = priorities && ids.some((id) => {
    const priority = priorities.get(id)!;
    return priority.gamesPlayed !== firstPriority?.gamesPlayed || priority.waitMs !== firstPriority?.waitMs;
  });
  // Try all ways to choose 4 players from pool (bounded pool small)
  const combs4 = combinations(ids, 4);
  for (const four of combs4) {
    // Try all team assignments for these 4
    // Fix order of four
    const [p1, p2, p3, p4] = four;
    // Possible splits: (p1,p2)-(p3,p4), (p1,p3)-(p2,p4), (p1,p4)-(p2,p3)
    const splits = [
      { teamA: [p1, p2] as string[], teamB: [p3, p4] as string[] },
      { teamA: [p1, p3] as string[], teamB: [p2, p4] as string[] },
      { teamA: [p1, p4] as string[], teamB: [p2, p3] as string[] },
    ];
    const fairness = compareWait && priorities && bestFour
      ? compareGroupFairness(four, bestFour, priorities) : 0;
    if (fairness > 0) continue;
    for (const split of splits.filter((candidate) => ignoreLockedPartners || !validateLockedPartnerTeams(session, candidate.teamA, candidate.teamB))) {
      const gap = Math.abs((strength(split.teamA[0]!) + strength(split.teamA[1]!))
        - (strength(split.teamB[0]!) + strength(split.teamB[1]!)));
      const groupPriority = four === bestFour ? 0 : fairness;
      const preference = groupPriority || (partnerships && best
        ? gap - bestGap || comparePartnerships(split, best, partnerships)
        : 0);
      if (preference > 0) continue;
      const score = evaluateSplit(split, state, session, teammateCount, opponentCount, gap);
      if (preference < 0 || (preference === 0 && score < bestScore)) {
        bestScore = score;
        bestGap = gap;
        bestFour = four;
        best = split;
      }
    }
  }
  return best;
}

function combinations(arr: string[], k: number): string[][] {
  const result: string[][] = [];
  const chosen: string[] = [];
  function backtrack(index: number) {
    if (chosen.length === k) {
      result.push([...chosen]);
      return;
    }
    for (let i = index; i < arr.length; i++) {
      const ci = arr[i]; if (typeof ci === 'string') { chosen.push(ci); }
      backtrack(i + 1);
      chosen.pop();
    }
  }
  backtrack(0);
  return result;
}

function evaluateSplit(
  split: { teamA: string[]; teamB: string[] },
  state: AppState,
  session: Session,
  teammateCount: Map<string, number>,
  opponentCount: Map<string, number>,
  strengthGap?: number,
): number {
  let score = 0;
  // balance strength
  const sideStrength = (team: string[]) => team.reduce((sum, id) => sum + getStrengthEstimate(state, session, id), 0);
  score += (strengthGap ?? Math.abs(sideStrength(split.teamA) - sideStrength(split.teamB))) * 10;
  // teammate repeats - stronger penalty
  const ta1 = split.teamA[0]!; const ta2 = split.teamA[1]!; const tb1 = split.teamB[0]!; const tb2 = split.teamB[1]!; const tk1 = getPairKey(ta1,ta2); const tk2 = getPairKey(tb1,tb2);
  score += (teammateCount.get(tk1) || 0) * 20;
  score += (teammateCount.get(tk2) || 0) * 20;
  // opponent repeats
  for (let i = 0; i < split.teamA.length; i++) {
    const ta = split.teamA[i]!;
    for (let j = 0; j < split.teamB.length; j++) {
      const tb = split.teamB[j]!;
      if(!ta || !tb) continue; const ok = getPairKey(ta, tb);
      score += (opponentCount.get(ok) || 0) * 5;
    }
  }
  return score;
}
