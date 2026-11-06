/* ==========================================================================
   WrenQueue Auto Fill matchmaking (Prompt 1).
   ========================================================================== */

import type { AppState, Player, Session } from "@/app/wrenque/lib/store";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";
import { baseStrengthForSkill, skillTierFor, type SkillTier } from "@/app/wrenque/lib/skill";

export type AutoFillFilters = Record<SkillTier, boolean> & { ranked: boolean };

export type AutoFillProposal = {
  teamA: string[];
  teamB: string[];
  ranked: boolean;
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
  // Get checked in players
  const eligible: Player[] = [];
  for (const pid of session.playerIds) {
    if (playing.has(pid)) continue;
    if (reserved.has(pid)) continue;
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
  // Start with enabled tiers
  let eligible = getEligiblePlayers(state, session, filters);
  // If fewer than 4, expand to other tiers as much as necessary
  if (eligible.length < 4) {
    // Try adding other tiers
    const allTiers: AutoFillFilters = {
      beginner: true,
      novice: true,
      "high-novice": true,
      "lower-intermediate": true,
      "advanced-intermediate": true,
      advanced: true,
      ranked: filters.ranked,
    };
    eligible = getEligiblePlayers(state, session, { ...allTiers, ranked: filters.ranked });
    // Remove duplicates already considered? easier to just get all and we'll prefer enabled?
    // But we need to "Prioritize players from the enabled skill tiers. If those tiers contain fewer than four eligible players, expand to other tiers only as much as necessary to complete the group."
    const enabledEligible = getEligiblePlayers(state, session, filters);
    const enabledSet = new Set(enabledEligible.map((p) => p.id));
    const others = eligible.filter((p) => !enabledSet.has(p.id));
    // combine enabled first, then others as needed
    eligible = [...enabledEligible];
    for (const o of others) {
      if (eligible.length >= 4) break;
      eligible.push(o);
    }
  }
  if (eligible.length < 4) {
    return { error: "Not enough eligible players to auto-fill (need at least 4)." };
  }
  // Bound search: take top candidates by priority
  const { teammateCount, opponentCount } = getHistory(session);
  // Score candidates for priority
  const scored = eligible.map((p) => ({
    player: p,
    gamesPlayed: getGamesPlayedForPlayer(state, session.id, String(p.id)),
    waitMs: session.queueEnteredAt?.[String(p.id)] ? Math.max(0, Date.now() - Date.parse(session.queueEnteredAt[String(p.id)]!)) : 0,
    strength: getStrengthEstimate(state, session, String(p.id)),
  }));
  // Sort by fewer games played asc, longer wait time desc
  scored.sort((a, b) => {
    if (a.gamesPlayed !== b.gamesPlayed) return a.gamesPlayed - b.gamesPlayed;
    if (b.waitMs !== a.waitMs) return b.waitMs - a.waitMs;
    return a.player.name.localeCompare(b.player.name);
  });
  // Take bounded set (e.g., top 12 or all if small)
  const pool = scored.slice(0, Math.min(12, scored.length)).map((s) => s.player).filter((x): x is Player => !!x);
  // Try combinations to find best balanced team assignment
  // Generate combinations of 4 from pool
  const best = findBestMatch(pool, state, session, teammateCount, opponentCount);
  if (!best) {
    // fallback: just take first 4 in priority order
    const chosen = scored.slice(0, 4).map((s) => s.player.id);
    // assign teams to balance
    const teamA = [chosen[0]!, chosen[2]!];
    const teamB = [chosen[1]!, chosen[3]!];
    return { teamA, teamB, ranked: filters.ranked };
  }
  return { ...best, ranked: filters.ranked };
}

function findBestMatch(
  pool: Player[],
  state: AppState,
  session: Session,
  teammateCount: Map<string, number>,
  opponentCount: Map<string, number>,
): { teamA: string[]; teamB: string[] } | null {
  const ids = pool.map((p) => p.id);
  if (ids.length < 4) return null;
  let bestScore = Infinity;
  let best: { teamA: string[]; teamB: string[] } | null = null;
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
    for (const split of splits) {
      const score = evaluateSplit(split, state, session, teammateCount, opponentCount);
      if (score < bestScore) {
        bestScore = score;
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
): number {
  let score = 0;
  // balance strength
  const sA = split.teamA.reduce((sum, id) => sum + getStrengthEstimate(state, session, id), 0);
  const sB = split.teamB.reduce((sum, id) => sum + getStrengthEstimate(state, session, id), 0);
  score += Math.abs(sA - sB) * 10;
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
