import {
  addPlayer,
  addQueuedGame,
  cancelGame,
  checkInPlayer,
  completeGame,
  editKingQueenTeam,
  getActiveSession,
  getKingQueenActiveMatch,
  getKingQueenNextChallenger,
  getKingQueenRotation,
  getKingQueenTeamEligiblePlayerIds,
  getKingQueenTeams,
  getQueueEligiblePlayerIds,
  getSnapshot,
  getWaitingPlayerIds,
  moveKingQueenTeam,
  registerKingQueenTeam,
  removeKingQueenHolder,
  removeKingQueenTeam,
  setKingQueenEnabled,
  startKingQueenTeam,
  startSession,
} from "@/app/wrenque/lib/store";
import { setKingQueenAvailabilityForTesting } from "@/app/wrenque/lib/feature-availability";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

(process.env as Record<string, string | undefined>).NODE_ENV = "test";
assert(setKingQueenAvailabilityForTesting(true), "test-only override enables the retained feature implementation");

const session = startSession({ name: "Winner stays acceptance", courtCount: 2 });
assert(session, "session starts with existing court-count configuration");
const current = () => getActiveSession(getSnapshot())!;
assert(setKingQueenEnabled(true), "administrator can turn King & Queen on");

const people = Array.from({ length: 12 }, (_, index) => addPlayer(`KQ Rotation Player ${index + 1}`, "novice"));
assert(people.every(Boolean), "players register individually first");
for (const player of people) assert(checkInPlayer(player!.id), "each player checks in");
const ids = people.map((player) => player!.id);
const team = (name: string, first: number, second: number, courtId = "court-1") => registerKingQueenTeam({
  name,
  playerIds: [ids[first]!, ids[second]!],
  courtId,
});

const teamAResult = team("Team A", 0, 1);
const teamBResult = team("Team B", 2, 3);
const teamCResult = team("Team C", 4, 5);
const teamDResult = team("Team D", 6, 7);
const teamEResult = team("Court 2 E", 8, 9, "court-2");
const teamFResult = team("Court 2 F", 10, 11, "court-2");
assert([teamAResult, teamBResult, teamCResult, teamDResult, teamEResult, teamFResult].every((item) => item.ok), "six premade teams register across two independent courts");
const [teamA, teamB, teamC, teamD, teamE, teamF] = [teamAResult, teamBResult, teamCResult, teamDResult, teamEResult, teamFResult].map((item) => item.ok ? item.team : undefined);
assert(teamA && teamB && teamC && teamD && teamE && teamF, "registered team identities are available");
assert(getWaitingPlayerIds(current()).length === 0, "team registration removes its players from Main FIFO");
assert(!getKingQueenTeamEligiblePlayerIds(current()).includes(ids[0]!), "a player cannot belong to a second team");
assert(!getQueueEligiblePlayerIds(current()).includes(ids[0]!), "K&Q members are excluded from normal Game Queue eligibility");
assert(!addQueuedGame({ teamA: [ids[0]!, ids[1]!], teamB: [ids[8]!, ids[9]!] }).ok, "normal Game Queue cannot reserve a King & Queen member");
assert(!team("Duplicate player", 0, 10).ok, "duplicate team membership is rejected across courts");

const oldOrder = getKingQueenRotation(current(), "court-1")!.waitingTeamIds.join(",");
const renamed = editKingQueenTeam(teamB.id, { name: "Team B renamed", playerIds: teamB.playerIds, courtId: "court-1" });
assert(renamed.ok && renamed.team.name === "Team B renamed", "waiting team name can be edited");
assert(getKingQueenRotation(current(), "court-1")!.waitingTeamIds.join(",") === oldOrder, "editing in place preserves the team waiting position");
const replacement = ids[0]!;
const replaceResult = editKingQueenTeam(teamB.id, { name: "Team B renamed", playerIds: [teamB.playerIds[0], replacement], courtId: "court-1" });
assert(!replaceResult.ok, "a player already assigned to another team cannot replace a team member");
assert(moveKingQueenTeam(teamD.id, "up"), "admin can reorder waiting teams");
assert(getKingQueenNextChallenger(current(), "court-1")?.id === teamA.id, "reordering a later team preserves the FIFO head");
assert(moveKingQueenTeam(teamD.id, "down"), "admin can restore the original team ordering");

const matchesBeforeHolder = current().matches.length;
const holderStart = startKingQueenTeam(teamA.id, "court-1");
assert(holderStart.ok && holderStart.kind === "holder", "first Start establishes the initial court holder");
assert(current().matches.length === matchesBeforeHolder, "initial holder assignment creates no fake match result");
assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-1")?.holderTeamId === teamA.id, "Team A becomes Court 1 holder");
assert(getKingQueenNextChallenger(current(), "court-1")?.id === teamB.id, "first waiting team is next challenger");

const match1Start = startKingQueenTeam(teamB.id, "court-1");
assert(match1Start.ok && match1Start.kind === "match", "Start directly creates the first match");
const match1 = match1Start.match;
assert(match1.teamA.join(",") === teamA.playerIds.join(",") && match1.teamB.join(",") === teamB.playerIds.join(","), "holder is Team A and selected challenger is Team B");
assert(match1.courtId === "court-1" && current().queuedGames.length === 0, "match starts on its configured court with no Game Queue reservation");
assert(getKingQueenActiveMatch(current(), "court-1")?.id === match1.id, "Live Courts exposes the direct-start match");
assert(completeGame(match1.id, "A"), "holder win is recorded once");
assert(getKingQueenRotation(current(), "court-1")?.holderTeamId === teamA.id, "holder remains after winning");
assert(getKingQueenNextChallenger(current(), "court-1")?.id === teamC.id, "next challenger advances automatically in FIFO");
assert(getKingQueenRotation(current(), "court-1")?.waitingTeamIds.join(",") === [teamC.id, teamD.id, teamB.id].join(","), "losing challenger pair returns to the queue tail");

const match2Start = startKingQueenTeam(teamC.id, "court-1");
assert(match2Start.ok && match2Start.kind === "match", "next challenger starts without manual pairing");
assert(match2Start.match.teamA[0] === teamA.playerIds[0] && match2Start.match.teamB[0] === teamC.playerIds[0], "second match uses holder versus next FIFO challenger");
assert(completeGame(match2Start.match.id, "A"), "second holder win completes");
assert(getKingQueenNextChallenger(current(), "court-1")?.id === teamD.id, "third team is advanced as the next challenger");
assert(getKingQueenRotation(current(), "court-1")?.waitingTeamIds.join(",") === [teamD.id, teamB.id, teamC.id].join(","), "second loser moves to tail with its pairing unchanged");

const match3Start = startKingQueenTeam(teamD.id, "court-1");
assert(match3Start.ok && match3Start.kind === "match", "third direct match starts");
assert(completeGame(match3Start.match.id, "B"), "challenger win is recorded");
assert(getKingQueenRotation(current(), "court-1")?.holderTeamId === teamD.id, "winning challenger becomes holder");
assert(getKingQueenRotation(current(), "court-1")?.waitingTeamIds.join(",") === [teamB.id, teamC.id, teamA.id].join(","), "previous holder returns to the queue tail with its pairing");
assert(getKingQueenNextChallenger(current(), "court-1")?.id === teamB.id, "Team B becomes the next challenger");
assert(current().matches.filter((match) => match.kingQueenTeamAId || match.kingQueenTeamBId).length === 3, "each actual result is stored once");

const court2Holder = startKingQueenTeam(teamE.id, "court-2");
assert(court2Holder.ok && court2Holder.kind === "holder", "Court 2 can establish an independent holder");
const court2Game = startKingQueenTeam(teamF.id, "court-2");
assert(court2Game.ok && court2Game.kind === "match", "Court 2 starts its own challenger directly");
assert(getKingQueenRotation(current(), "court-1")?.holderTeamId === teamD.id, "Court 2 start does not change Court 1 holder");
assert(cancelGame(court2Game.match.id), "an admin can void an active K&Q match without fabricating a result");
assert(current().matches.find((match) => match.id === court2Game.match.id)?.status === "voided", "voided match remains in history");
assert(getKingQueenRotation(current(), "court-2")?.holderTeamId === teamE.id && getKingQueenNextChallenger(current(), "court-2")?.id === teamF.id, "voided challenger returns to the head while holder stays");

assert(removeKingQueenTeam(teamB.id), "admin can remove a waiting team");
assert(current().waitingQueue.slice(-2).join(",") === teamB.playerIds.join(","), "removing a team returns both players to Main FIFO tail");
assert(!getKingQueenTeams(current()).some((team) => team.id === teamB.id), "removed team leaves active enrollment");
assert(!current().waitingQueue.some((id) => current().kingQueenTeams?.filter((team) => !team.archivedAt).some((team) => team.playerIds.includes(id))), "a player is never in Main and an active K&Q team at once");
assert(removeKingQueenHolder(teamE.id), "idle holder requires and supports an explicit resolution action");
assert(current().waitingQueue.slice(-2).join(",") === teamE.playerIds.join(","), "resolved holder returns to Main in original pair order");

/* OFF pauses matchmaking while retaining every team, rotation, and live match. */
const reenterB = registerKingQueenTeam({ name: "Replacement B", playerIds: teamB.playerIds, courtId: "court-1" });
assert(reenterB.ok, "removed team members can be explicitly registered again");
const currentHolder = getKingQueenRotation(current(), "court-1")?.holderTeamId;
assert(currentHolder, "Court 1 still has its current holder");
const nextTeam = getKingQueenNextChallenger(current(), "court-1");
assert(nextTeam, "Court 1 has a challenger available");
const rotationBeforeMatch = JSON.stringify(current().kingQueenRotations);
const activeMatch = startKingQueenTeam(nextTeam.id, "court-1");
assert(activeMatch.ok && activeMatch.kind === "match", "another challenger starts");
const rotationBeforePause = JSON.stringify(current().kingQueenRotations);
const teamsBeforePause = JSON.stringify(current().kingQueenTeams);
const queueBeforePause = [...current().waitingQueue];
assert(setKingQueenEnabled(false), "mode can be turned off during play");
assert(current().matches.some((match) => match.id === activeMatch.match.id && match.status === "live"), "OFF preserves the active match");
assert(JSON.stringify(current().kingQueenRotations) === rotationBeforePause, "OFF preserves court holders and waiting rotations exactly");
assert(JSON.stringify(current().kingQueenTeams) === teamsBeforePause, "OFF preserves all team records without archiving them");
assert(current().waitingQueue.join(",") === queueBeforePause.join(","), "OFF does not move team members into Main Waiting Queue");
assert(!startKingQueenTeam(nextTeam.id, "court-1").ok, "OFF blocks another King & Queen match start");
assert(!moveKingQueenTeam(teamA.id, "up"), "OFF blocks rotation reordering");
assert(!registerKingQueenTeam({ name: "Disabled enrollment", playerIds: [ids[8]!, ids[9]!], courtId: "court-1" }).ok, "OFF blocks new team enrollment");
assert(!removeKingQueenTeam(teamC.id), "OFF prevents team removal from mutating preserved data");
assert(completeGame(activeMatch.match.id, "A"), "an existing match can finish while King & Queen is paused");
assert(JSON.stringify(current().kingQueenRotations) === rotationBeforeMatch, "finishing while OFF restores the original holder and challenger order without rotating");
assert(setKingQueenEnabled(true), "mode can be turned on while an old match continues");
assert(JSON.stringify(current().kingQueenRotations) === rotationBeforeMatch, "OFF then ON restores the exact saved rotation without duplicates");
assert(JSON.stringify(current().kingQueenTeams) === teamsBeforePause, "OFF then ON restores the same teams without duplicates");
assert(current().kingQueenRotations?.find((rotation) => rotation.courtId === "court-1")?.holderTeamId === currentHolder, "paused completion keeps the original holder");

console.log("PASS King & Queen team registration, edits, FIFO, direct court starts, winner-stays rotation, independent courts, removal, resolution, OFF/ON and player exclusivity");
