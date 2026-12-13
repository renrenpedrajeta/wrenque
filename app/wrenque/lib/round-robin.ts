export type Round = { games: [string, string][]; bye: string | null };
export type Schedule = { id: string; startedAt?: number; rounds: Round[] };

// Persisted array positions are immutable. The tournament UUID namespaces
// match numbers across repeated tournaments in the same venue session.
export function roundRobinMatchId(schedule: Schedule, round: number, game: number) {
  return schedule.id + "/" + round + "/" + game;
}

// Positions 1..size-1 rotate clockwise. Position zero stays fixed.
function seedAt(position: number, round: number, size: number) {
  return position === 0 ? 0 : 1 + (position - 1 - round + size - 1) % (size - 1);
}
export function circleSchedule(ids: string[]): Round[] {
  const size = ids.length + ids.length % 2;
  return Array.from({ length: size - 1 }, (_, round) => {
    const games: Round["games"] = [];
    let bye: string | null = null;
    for (let i = 0; i < size / 2; i++) {
      const a = ids[seedAt(i, round, size)], b = ids[seedAt(size - 1 - i, round, size)];
      if (a && b) games.push([a, b]);
      else bye = a ?? b ?? null;
    }
    return { games, bye };
  });
}

// Validate the persisted positions without constructing a replacement schedule.
export function validSchedule(value: unknown, ids: string[]): value is Schedule {
  const s = value as Partial<Schedule> | null;
  const size = ids.length + ids.length % 2;
  if (ids.length < 4 || !s || typeof s.id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s.id) ||
      !Array.isArray(s.rounds) || s.rounds.length !== size - 1) return false;
  return s.rounds.every((round, r) => {
    if (!round || !Array.isArray(round.games) || round.games.length !== Math.floor(ids.length / 2)) return false;
    let game = 0, bye: string | null = null;
    for (let i = 0; i < size / 2; i++) {
      const a = ids[seedAt(i, r, size)], b = ids[seedAt(size - i - 1, r, size)];
      if (!a || !b) { bye = a ?? b ?? null; continue; }
      const pair = round.games[game++];
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0] !== a || pair[1] !== b) return false;
    }
    return round.bye === bye;
  });
}
