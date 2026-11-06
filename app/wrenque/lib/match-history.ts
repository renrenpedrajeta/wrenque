import type { Match, Session } from "@/app/wrenque/lib/store";

/* ==========================================================================
   WRENQUE — match-history selectors.

   Match history is the audit trail of a session's recorded games: completed
   results plus voided records. A voided match is never deleted, so it stays in
   this list and is marked voided rather than hidden. Live matches are not
   history yet (no declared result), so they are excluded. Records keep the
   stored order, which is chronological because matches are appended as they
   start.
   ========================================================================== */

export function getMatchHistory(session: Session | undefined): Match[] {
  if (!session) return [];
  return session.matches.filter((match) => match.status !== "live");
}

export type MatchOutcome = "A" | "B" | "voided" | "none";

/* The recorded outcome of a history match. Voided records carry no winner;
   a completed record with no valid winner is reported as "none" rather than
   inventing a result. */
export function getMatchOutcome(match: Match): MatchOutcome {
  if (match.status === "voided") return "voided";
  if (match.winner === "A" || match.winner === "B") return match.winner;
  return "none";
}

export function matchOutcomeLabel(outcome: MatchOutcome): string {
  if (outcome === "A") return "Team A won";
  if (outcome === "B") return "Team B won";
  if (outcome === "voided") return "Voided";
  return "No result";
}
