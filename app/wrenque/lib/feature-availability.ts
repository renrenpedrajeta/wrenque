/* Presentation switches for matchmaking modes that are temporarily unavailable. */
export const KING_QUEEN_AVAILABLE = false;

let kingQueenTestOverride: boolean | undefined;

export function isKingQueenAvailable(): boolean {
  return kingQueenTestOverride ?? KING_QUEEN_AVAILABLE;
}

/* Acceptance tests may exercise the retained implementation while the shipped
   application keeps King & Queen unavailable. This cannot be enabled by UI. */
export function setKingQueenAvailabilityForTesting(available: boolean): boolean {
  if (process.env.NODE_ENV !== "test") return false;
  kingQueenTestOverride = available;
  return true;
}
