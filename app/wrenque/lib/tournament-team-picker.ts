import type { Player, TournamentTeam } from "@/app/wrenque/lib/store";

export function filterTournamentTeamPlayers(
  players: Player[],
  teams: TournamentTeam[],
  options: { selectedPlayerId?: string; otherSelectedPlayerId?: string; editingTeamId?: string; query?: string } = {},
): Player[] {
  const assignedElsewhere = new Set(teams
    .filter((team) => team.id !== options.editingTeamId)
    .flatMap((team) => team.playerIds));
  if (options.otherSelectedPlayerId) assignedElsewhere.add(options.otherSelectedPlayerId);
  const query = options.query?.trim().toLowerCase() ?? "";
  return players
    .filter((player) => (!assignedElsewhere.has(player.id) || player.id === options.selectedPlayerId) &&
      (!query || player.name.toLowerCase().includes(query)))
    .sort((left, right) => left.name.localeCompare(right.name));
}
