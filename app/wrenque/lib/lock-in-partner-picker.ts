export type PartnerPickerPlayer = { id: string; name: string };

/* Keep this picker's current value visible while excluding both its other
   field and IDs already assigned in any partnership row. */
export function filterPartnerPickerPlayers<T extends PartnerPickerPlayer>(
  players: T[],
  selectedId: string,
  excludedId: string | undefined,
  query: string,
  excludedIds: ReadonlySet<string> = new Set(),
): T[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return players.filter((player) =>
    player.id === selectedId || (
      player.id !== excludedId &&
      !excludedIds.has(player.id) &&
      player.name.toLocaleLowerCase().includes(normalizedQuery)
    ),
  );
}
