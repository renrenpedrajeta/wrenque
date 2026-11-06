import type { AppState, Session } from "@/app/wrenque/lib/store";
import { getPlayer, getQueuedGames } from "@/app/wrenque/lib/store";

/* A queued game reduced to everything a player-facing screen needs: a stable
   id, its 1-based position, a human label and resolved player names. Derived
   from the live session on every render — never stored, never hardcoded. */
export type DisplayGame = {
  id: string;
  number: number;
  label: string;
  teamA: string[];
  teamB: string[];
};

export function formatGameNumber(position: number): string {
  return position.toString().padStart(2, "0");
}

/* The first queued game is next; every later one follows the game before it. */
export function gameLabel(index: number): string {
  return index === 0 ? "NEXT UP" : `AFTER GAME ${formatGameNumber(index)}`;
}

function playerName(state: AppState, playerId: string): string {
  return getPlayer(state, playerId)?.name ?? "Unknown player";
}

/* Only the session's queued games appear here, in their existing queue order.
   Live/completed/voided matches are a different collection and are never read,
   so they cannot surface as upcoming games. */
export function buildDisplayGames(
  state: AppState,
  session: Session | undefined,
): DisplayGame[] {
  return getQueuedGames(session).map((game, index) => ({
    id: game.id,
    number: index + 1,
    label: gameLabel(index),
    teamA: game.teamA.map((playerId) => playerName(state, playerId)),
    teamB: game.teamB.map((playerId) => playerName(state, playerId)),
  }));
}
