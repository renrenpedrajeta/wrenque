import type { AppState, Player, Session, SkillLevel } from "@/app/wrenque/lib/store";
import { getGamesPlayedForPlayer } from "@/app/wrenque/lib/stats";

/* A single row of derived, presentational data used by both the Waiting Queue
   table and the Add-Game / Start-Game player dropdowns. It is computed on the
   fly from the store — never stored — so the fields can never drift from the
   session's real state. */
export type PlayerOption = {
  id: string;
  name: string;
  skillLevel: SkillLevel;
  /* Milliseconds waited in the current, uninterrupted queue period, or null
     when the player is not currently in the waiting queue. */
  waitingMs: number | null;
  gamesPlayed: number;
};

/* How long the player has held their current place in the queue. The queue
   removes a player the moment a game starts or reserves them, so an entry's
   presence here is exactly "waiting, uninterrupted" — the timestamp is dropped
   on exit and restarted on return. Returns null when untimed (not queued, or a
   legacy entry with no recorded time). */
export function waitingMsFor(
  session: Session | undefined,
  playerId: string,
  now: number,
): number | null {
  const enteredAt = session?.queueEnteredAt?.[playerId];
  if (!enteredAt) return null;
  const entered = Date.parse(enteredAt);
  if (Number.isNaN(entered)) return null;
  return Math.max(0, now - entered);
}

/* Waiting time as MM:SS (minutes grow past 59 rather than rolling over, since a
   queue can exceed an hour). A null time renders as an em dash. */
export function formatWaitingTime(ms: number | null): string {
  if (ms === null) return "—";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds
    .toString()
    .padStart(2, "0")}`;
}

export function formatGamesPlayed(count: number): string {
  return count === 1 ? "1 game" : `${count} games`;
}

/* Builds the display rows for a set of players, preserving the caller's order
   (which the dropdowns supply from the authoritative Waiting Queue). */
export function buildPlayerOptions(
  state: AppState,
  session: Session | undefined,
  players: readonly Player[],
  now: number,
): PlayerOption[] {
  return players.map((player) => ({
    id: player.id,
    name: player.name,
    skillLevel: player.skillLevel,
    waitingMs: waitingMsFor(session, player.id, now),
    gamesPlayed: session
      ? getGamesPlayedForPlayer(state, session.id, player.id)
      : 0,
  }));
}
