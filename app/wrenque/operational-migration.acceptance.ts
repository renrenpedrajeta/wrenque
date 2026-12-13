import { analyzeMigrationSnapshot, mergeMigrationSnapshots, type MigrationSnapshot } from "@/app/wrenque/lib/operational-migration";
import { storageKeyForVenue } from "@/app/wrenque/lib/venue-storage-scope";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const playerA = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "A", skillLevel: "novice", createdAt: "2026-01-01T00:00:00.000Z" };
const playerB = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "B", skillLevel: "advanced", createdAt: "2026-01-01T00:00:00.000Z" };
const sessionA = { id: "11111111-1111-4111-8111-111111111111", name: "Local", status: "active" as const, createdAt: "2026-01-01T00:00:00.000Z", playerIds: [playerA.id, playerB.id], waitingQueue: [playerB.id, playerA.id], queuedGames: [], matches: [], courtCount: 2 };
const local: MigrationSnapshot = { players: [playerA, playerB], sessions: [sessionA], activeSessionId: sessionA.id };
assert(analyzeMigrationSnapshot(local).ok, "valid snapshots with stable IDs are accepted");
const exact = mergeMigrationSnapshots(null, local);
assert(exact.ok && JSON.stringify(exact.snapshot) === JSON.stringify(local), "empty-server import preserves the full original snapshot");
const server: MigrationSnapshot = { players: [playerA], sessions: [], activeSessionId: null };
const merged = mergeMigrationSnapshots(server, local);
assert(merged.ok, "non-conflicting server and local records merge");
if (merged.ok) {
  assert(merged.snapshot.players.length === 2 && merged.snapshot.sessions[0]?.id === sessionA.id, "merge preserves both sources and stable IDs");
  const waitingQueue = (merged.snapshot.sessions[0] as unknown as { waitingQueue: string[] }).waitingQueue;
  assert(waitingQueue.join(",") === `${playerB.id},${playerA.id}`, "FIFO ordering in session records is preserved exactly");
}
const repeated = mergeMigrationSnapshots(merged.ok ? merged.snapshot : null, local);
assert(repeated.ok && repeated.snapshot.players.length === 2 && repeated.snapshot.sessions.length === 1, "duplicate imports are idempotent by record ID");
const changedPlayer = { ...playerA, name: "Changed" };
const conflict = mergeMigrationSnapshots(server, { ...local, players: [changedPlayer, playerB] });
assert(!conflict.ok && conflict.issues.some((issue) => issue.includes("different server and local records")), "conflicting stable IDs stop import");
const duplicateName = analyzeMigrationSnapshot({ ...local, players: [playerA, { ...playerB, name: " a " }] });
assert(!duplicateName.ok && duplicateName.issues.some((issue) => issue.includes("duplicated or ambiguous")), "duplicate player names require review");
const multiActive = mergeMigrationSnapshots(server, { ...local, sessions: [sessionA, { ...sessionA, id: "22222222-2222-4222-8222-222222222222" }] });
assert(!multiActive.ok, "an import cannot create a second active session");
const malformed = analyzeMigrationSnapshot({ players: [], sessions: [], activeSessionId: "missing" });
assert(!malformed.ok, "inconsistent active-session pointers are rejected");
const tournamentTeam = { id: "22222222-2222-4222-8222-222222222222", teamNumber: 1, name: "Team 1", playerIds: [playerA.id, playerB.id], createdAt: "2026-01-01T00:00:00.000Z" };
const tournamentSession = { ...sessionA, tournament: { schemaVersion: 2, lifecycle: "registration", teams: [tournamentTeam], nextTeamNumber: 2 } };
const tournamentSnapshot = { ...local, sessions: [tournamentSession] };
assert(analyzeMigrationSnapshot(tournamentSnapshot).ok, "valid tournament teams and player references are accepted for hydration");
const legacyTournament = { ...sessionA, tournament: { schemaVersion: 1, lifecycle: "registration" } };
assert(analyzeMigrationSnapshot({ ...local, sessions: [legacyTournament] }).ok, "legacy schema-version-1 Tournament Registration remains readable");
const invalidTournamentMembership = { ...tournamentSession, tournament: { ...tournamentSession.tournament, teams: [tournamentTeam, { ...tournamentTeam, id: "33333333-3333-4333-8333-333333333333", teamNumber: 2 }] , nextTeamNumber: 3 } };
const invalidMembershipCheck = analyzeMigrationSnapshot({ ...local, sessions: [invalidTournamentMembership] });
assert(!invalidMembershipCheck.ok && invalidMembershipCheck.issues.some((issue) => issue.includes("assigned to more than one team")), "invalid repeated Tournament player membership is rejected before hydration");
const externalTournamentPlayer = { ...tournamentSession, tournament: { ...tournamentSession.tournament, teams: [{ ...tournamentTeam, playerIds: [playerA.id, "99999999-9999-4999-8999-999999999999"] }] } };
const externalPlayerCheck = analyzeMigrationSnapshot({ ...local, sessions: [externalTournamentPlayer] });
assert(!externalPlayerCheck.ok && externalPlayerCheck.issues.some((issue) => issue.includes("outside this venue snapshot")), "Tournament teams cannot hydrate with a missing venue player profile");
const counterReuseCheck = analyzeMigrationSnapshot({ ...local, sessions: [{ ...tournamentSession, tournament: { ...tournamentSession.tournament, nextTeamNumber: 1 } }] });
assert(!counterReuseCheck.ok && counterReuseCheck.issues.some((issue) => issue.includes("could reuse a number")), "an unsafe Tournament team counter is rejected before hydration");
const venueA = "33333333-3333-4333-8333-333333333333", venueB = "44444444-4444-4444-8444-444444444444";
assert(storageKeyForVenue("wq.sessions", venueA) !== storageKeyForVenue("wq.sessions", venueB), "two venues have isolated browser persistence keys");
assert(storageKeyForVenue("wq.sessions", null) === "wq.sessions", "legacy unscoped localStorage key remains untouched");
assert(storageKeyForVenue("wq.sessions", "not-a-uuid") === "wq.sessions", "invalid scope cannot redirect storage into another namespace");
console.log("PASS migration snapshot validation, safe merge, replay deduplication, conflicts, FIFO, Tournament compatibility, and active-session rules");
