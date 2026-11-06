import type { AppState, Match, Session } from "@/app/wrenque/lib/store";
import { skillOrderValue } from "@/app/wrenque/lib/skill";

/* ==========================================================================
   WRENQUE — derived rankings.

   All statistics are calculated from match records on demand. Nothing is
   written back to the Player model: correcting a completed match's winner or
   voiding it automatically changes every number below, which is what Prompt 6
   match-history edits will rely on. Live, queued and voided games never count;
   only `status === "completed"` matches with a declared winner count, and each
   counts exactly once per player. Unranked matches remain part of session
   matchmaking history, but do not contribute to official ranking totals.

   ORDERING RULES
   --------------
   1. Primary criteria (unchanged): win rate desc, wins desc, games played desc.
   2. Tie-breakers apply ONLY to players tied on all three primary criteria.
      Inside such a tie group the order is decided by, in order:
        a. average duration of the player's completed winning matches that
           carry valid timing (shorter average ranks higher),
        b. average skill level of the opponents beaten in those winning matches
           (higher average ranks higher),
        c. normalized player name, then player id (deterministic fallback).
   3. A tie-break metric is consulted only when EVERY member of the tie group
      has that metric available; a missing measurement is never imputed. See
      TieBreakMetric and computeTieBreakMetric.
   4. The final list is numbered with unique consecutive positions 1..N, so the
      podium (1/2/3) is always unambiguous and medals are never duplicated.
   ========================================================================== */

export type PlayerRecord = {
  playerId: string;
  wins: number;
  losses: number;
};

export type RankedPlayer = {
  playerId: string;
  /* Final display position: unique and consecutive (1..N). */
  rank: number;
  wins: number;
  losses: number;
  /* wins + losses — a tie-breaker, never stored. */
  gamesPlayed: number;
  /* Percentage in [0, 100], precise before rounding for display. */
  winRate: number;
  name: string;
  /* Names the criterion that decided this player's position inside its tie
     group. Null when the primary criteria alone decided the position. */
  tieBreakReason: string | null;
};

/* Tie-break explanation labels. At most one is shown per player, and only
   when a tie-break (or its deterministic fallback) actually decided the
   order inside a tie group. */
export const TIE_BREAK_FASTER_WINS = "Tie-break: faster wins";
export const TIE_BREAK_TOUGHER_OPPONENTS = "Tie-break: tougher opponents";
export const TIE_BREAK_FALLBACK = "Tie-break: deterministic fallback";

/* A completed doubles match produces exactly one result per participant:
   the winners +1, the losers +1. */
export function applyMatchResult(
  acc: Map<string, PlayerRecord>,
  match: Match,
): void {
  if (match.status !== "completed" || match.ranked === false || match.winner !== "A" && match.winner !== "B") {
    return;
  }
  const winners = match.winner === "A" ? match.teamA : match.teamB;
  const losers = match.winner === "A" ? match.teamB : match.teamA;
  for (const playerId of winners) bump(acc, playerId, true);
  for (const playerId of losers) bump(acc, playerId, false);
}

function bump(
  acc: Map<string, PlayerRecord>,
  playerId: string,
  win: boolean,
): void {
  const record = acc.get(playerId) ?? { playerId, wins: 0, losses: 0 };
  if (win) record.wins += 1;
  else record.losses += 1;
  acc.set(playerId, record);
}

/* Win rate = wins / (wins + losses) × 100. A player with no completed
   games is exactly 0%, never a blank or "N/A". */
export function calculateWinRate(wins: number, losses: number): number {
  const played = wins + losses;
  if (played === 0) return 0;
  return (wins / played) * 100;
}

/* Display formatting: whole numbers render without decimals, everything else
   gets a single decimal place. 0% stays 0%. */
export function formatWinRate(rate: number): string {
  const clamped = Math.max(0, Math.min(100, rate));
  const rounded = Math.round(clamped * 10) / 10;
  return `${rounded}%`;
}

export function getCompletedMatches(session: Session | undefined): Match[] {
  if (!session) return [];
  return session.matches.filter(
    (match) =>
      match.status === "completed" &&
      match.ranked !== false &&
      (match.winner === "A" || match.winner === "B"),
  );
}

function nameFor(state: AppState, playerId: string): string {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player) return player.name;
  return playerId.slice(0, 24);
}

/* Normalized name, used only by the deterministic fallback: trimmed,
   whitespace collapsed, case-insensitive. The displayed name never changes. */
function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/* ---- Tie-break metrics --------------------------------------------------- */

/* Tie-break statistics for one player, derived from real match records only.
   A metric is present only when the underlying data exists:
   - avgWinDurationMs: mean duration of the player's completed winning
     matches that carry a valid startedAt/completedAt pair. Winning
     matches without usable timing are left out of the average; if none of the
     player's wins has usable timing the metric is absent.
   - avgOpponentSkill: mean skill level of the opponents the player beat in
     completed matches. Opponents that are unknown (not in the player list) are
     skipped; if nothing is known the metric is absent. */
export type TieBreakMetric = {
  avgWinDurationMs?: number;
  avgOpponentSkill?: number;
};

function computeTieBreakMetric(
  state: AppState,
  scope: Session[],
  playerId: string,
): TieBreakMetric {
  const durations: number[] = [];
  const opponentSkills: number[] = [];

  for (const session of scope) {
    for (const match of session.matches) {
      if (
        match.status !== "completed" ||
        match.ranked === false ||
        (match.winner !== "A" && match.winner !== "B")
      ) {
        continue;
      }
      const wonMatch =
        match.winner === "A"
          ? match.teamA.includes(playerId)
          : match.teamB.includes(playerId);
      if (!wonMatch) continue;

      const startedAt = Date.parse(match.startedAt);
      const completedAt = match.completedAt ? Date.parse(match.completedAt) : NaN;
      if (
        Number.isFinite(startedAt) &&
        Number.isFinite(completedAt) &&
        completedAt >= startedAt
      ) {
        durations.push(completedAt - startedAt);
      }

      const opponents = match.winner === "A" ? match.teamB : match.teamA;
      for (const opponentId of opponents) {
        const opponent = state.players.find(
          (candidate) => candidate.id === opponentId,
        );
        if (opponent) opponentSkills.push(skillOrderValue(opponent.skillLevel));
      }
    }
  }

  const metric: TieBreakMetric = {};
  if (durations.length > 0) {
    metric.avgWinDurationMs =
      durations.reduce((sum, value) => sum + value, 0) / durations.length;
  }
  if (opponentSkills.length > 0) {
    metric.avgOpponentSkill =
      opponentSkills.reduce((sum, value) => sum + value, 0) /
      opponentSkills.length;
  }
  return metric;
}

/* Pure competition ranking over an already-sorted list of win rates. Equal
   rates (compared precisely, never by displayed rounding) share a rank; the
   next different rate resumes at its 1-based position. Kept as a standalone
   helper for the tie semantics it documents; the displayed ranking itself now
   numbers players 1..N consecutively. */
export function assignCompetitionRanks(winRates: number[]): number[] {
  const ranks: number[] = [];
  winRates.forEach((rate, index) => {
    ranks.push(
      index > 0 && winRates[index - 1] === rate ? ranks[index - 1]! : index + 1,
    );
  });
  return ranks;
}

/* ---- Ranking ------------------------------------------------------------- */

type RankRow = {
  playerId: string;
  wins: number;
  losses: number;
  gamesPlayed: number;
  winRate: number;
  name: string;
  normalizedName: string;
  metric: TieBreakMetric;
  rank: number;
  tieBreakReason: string | null;
};

/* Derive, sort and number a ranking from a map of raw counts plus the set of
   players that must appear (even at 0-0). scope limits the tie-break
   statistics to the matches the ranking itself is built from (the session for
   session rankings, every session for all-time rankings). */
function buildRanking(
  state: AppState,
  acc: Map<string, PlayerRecord>,
  includeIds: string[],
  scope: Session[],
): RankedPlayer[] {
  const records = new Map(acc);
  for (const playerId of includeIds) {
    if (!records.has(playerId)) {
      records.set(playerId, { playerId, wins: 0, losses: 0 });
    }
  }

  const rows: RankRow[] = [...records.values()].map((record) => {
    const gamesPlayed = record.wins + record.losses;
    const name = nameFor(state, record.playerId);
    return {
      playerId: record.playerId,
      wins: record.wins,
      losses: record.losses,
      gamesPlayed,
      winRate: calculateWinRate(record.wins, record.losses),
      name,
      normalizedName: normalizeName(name),
      metric: computeTieBreakMetric(state, scope, record.playerId),
      rank: 0,
      tieBreakReason: null,
    };
  });

  /* Primary criteria only: tie groups stay contiguous and are resolved
     afterwards, so a tie-break can never move a player across groups. */
  rows.sort(comparePrimary);

  let index = 0;
  while (index < rows.length) {
    let end = index + 1;
    while (end < rows.length && samePrimary(rows[index]!, rows[end]!)) end += 1;

    if (end - index === 1) {
      rows[index]!.tieBreakReason = null;
    } else {
      resolveTieGroup(rows, index, end);
    }
    index = end;
  }

  /* Unique consecutive display positions. */
  rows.forEach((row, position) => {
    row.rank = position + 1;
  });

  return rows.map((row) => ({
    playerId: row.playerId,
    rank: row.rank,
    wins: row.wins,
    losses: row.losses,
    gamesPlayed: row.gamesPlayed,
    winRate: row.winRate,
    name: row.name,
    tieBreakReason: row.tieBreakReason,
  }));
}

function comparePrimary(a: RankRow, b: RankRow): number {
  if (b.winRate !== a.winRate) return b.winRate - a.winRate;
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
  return 0;
}

/* Tied on every primary criterion? Compared precisely — never on the
   rounded percentage that is shown on screen. */
function samePrimary(a: RankRow, b: RankRow): boolean {
  return (
    a.winRate === b.winRate &&
    a.wins === b.wins &&
    a.gamesPlayed === b.gamesPlayed
  );
}

/* Order a tie group and record why each player ended up where it did. A
   tie-break metric is only consulted when every member of the group has that
   metric, so a missing measurement never ranks anyone. */
function resolveTieGroup(rows: RankRow[], start: number, end: number): void {
  const group = rows.slice(start, end);
  const useDuration = group.every(
    (row) => row.metric.avgWinDurationMs !== undefined,
  );
  const useOpponentSkill = group.every(
    (row) => row.metric.avgOpponentSkill !== undefined,
  );

  group.sort((a, b) => {
    if (
      useDuration &&
      a.metric.avgWinDurationMs !== b.metric.avgWinDurationMs
    ) {
      return a.metric.avgWinDurationMs! - b.metric.avgWinDurationMs!;
    }
    if (
      useOpponentSkill &&
      a.metric.avgOpponentSkill !== b.metric.avgOpponentSkill
    ) {
      return b.metric.avgOpponentSkill! - a.metric.avgOpponentSkill!;
    }
    if (a.normalizedName !== b.normalizedName) {
      return a.normalizedName.localeCompare(b.normalizedName, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    }
    return a.playerId.localeCompare(b.playerId);
  });

  for (let i = 0; i < group.length; i += 1) {
    /* Every player of a tie group had its position decided by a tie-break.
       The label names the criterion that separated it from the player right
       above it; the group leader uses the player right below it. */
    const pair: [RankRow, RankRow] =
      i === 0 ? [group[0]!, group[1]!] : [group[i - 1]!, group[i]!];
    group[i]!.tieBreakReason = separationCriterion(
      pair[0],
      pair[1],
      useDuration,
      useOpponentSkill,
    );
  }

  rows.splice(start, end - start, ...group);
}

/* Which criterion separated two players of the same tie group? higher is the
   player that ended up above lower. */
function separationCriterion(
  higher: RankRow,
  lower: RankRow,
  useDuration: boolean,
  useOpponentSkill: boolean,
): string {
  if (
    useDuration &&
    higher.metric.avgWinDurationMs !== lower.metric.avgWinDurationMs
  ) {
    return TIE_BREAK_FASTER_WINS;
  }
  if (
    useOpponentSkill &&
    higher.metric.avgOpponentSkill !== lower.metric.avgOpponentSkill
  ) {
    return TIE_BREAK_TOUGHER_OPPONENTS;
  }
  return TIE_BREAK_FALLBACK;
}

/* ---- Session rankings ---------------------------------------------------- */

/* Current-session ranking: completed matches of this session only, plus (for
   an active session) every checked-in player even at 0-0. Voided/live matches
   never contribute. */
export function getSessionRankings(
  state: AppState,
  sessionId: string,
): RankedPlayer[] {
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return [];
  const acc = new Map<string, PlayerRecord>();
  for (const match of session.matches) applyMatchResult(acc, match);
  const includeIds = session.status === "active" ? session.playerIds : [];
  return buildRanking(state, acc, includeIds, [session]);
}

export function getPlayerStats(
  state: AppState,
  sessionId: string,
  playerId: string,
): PlayerRecord {
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  const acc = new Map<string, PlayerRecord>();
  if (session) {
    for (const match of session.matches) applyMatchResult(acc, match);
  }
  return acc.get(playerId) ?? { playerId, wins: 0, losses: 0 };
}

/* ---- All-time rankings --------------------------------------------------- */

/* Combine completed matches across every locally stored session (active or
   ended). Only players who actually played appear — no manufactured
   zeros. */
export function getAllTimeRankings(state: AppState): RankedPlayer[] {
  const acc = new Map<string, PlayerRecord>();
  for (const session of state.sessions) {
    for (const match of session.matches) applyMatchResult(acc, match);
  }
  return buildRanking(state, acc, [], state.sessions);
}

export function getPlayerAllTimeStats(
  state: AppState,
  playerId: string,
): PlayerRecord {
  const acc = new Map<string, PlayerRecord>();
  for (const session of state.sessions) {
    for (const match of session.matches) applyMatchResult(acc, match);
  }
  return acc.get(playerId) ?? { playerId, wins: 0, losses: 0 };
}

/* Session leaderboard rows: everyone who played at least one completed match,
   plus checked-in (0-0) players while the session is still active. */
export function getSessionLeaderboard(
  state: AppState,
  sessionId: string,
): RankedPlayer[] {
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return [];
  const acc = new Map<string, PlayerRecord>();
  for (const match of session.matches) applyMatchResult(acc, match);
  const includeIds =
    session.status === "active"
      ? session.playerIds
      : /* Ended sessions list participants only — 0-0 players who never
           took a court are not manufactured into the record. */
        [...acc.keys()];
  return buildRanking(state, acc, includeIds, [session]);
}
