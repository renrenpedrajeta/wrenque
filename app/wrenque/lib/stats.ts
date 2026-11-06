"use client";

import type { AppState } from "@/app/wrenque/lib/store";

/* ==========================================================================
   WRENQUE — derived stats.

   Games played is intentionally NOT an editable player field: it is derived
   from the session's completed, non-voided matches. Live and voided games
   never count; a match only counts once it finished with a declared winner.
   ========================================================================== */

export function getGamesPlayedForPlayer(
  state: AppState,
  sessionId: string,
  playerId: string,
): number {
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return 0;
  return session.matches.filter(
    (match) =>
      match.status === "completed" &&
      (match.teamA.includes(playerId) || match.teamB.includes(playerId)),
  ).length;
}