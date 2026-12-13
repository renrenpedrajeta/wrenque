import { generateAutoFill, getStrengthEstimate, isPlayerTierEnabled, type AutoFillFilters } from "@/app/wrenque/lib/autofill";
import type { AppState, Match, Player, Session } from "@/app/wrenque/lib/store";

const iso = "2026-10-30T00:00:00.000Z";
const tiers = ["beginner", "novice", "high-novice", "lower-intermediate", "advanced-intermediate", "advanced"] as const;
const filters: AutoFillFilters = {
  beginner: true,
  novice: true,
  "high-novice": true,
  "lower-intermediate": true,
  "advanced-intermediate": true,
  advanced: true,
  ranked: true,
};
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function player(id: string, skillLevel: Player["skillLevel"] = "novice"): Player {
  return { id, name: id, skillLevel, createdAt: iso };
}
function match(teamA: string[], teamB: string[], winner: "A" | "B" = "A"): Match {
  return { id: crypto.randomUUID(), sessionId: "s", courtId: "c", teamA, teamB, status: "completed", startedAt: iso, completedAt: iso, winner };
}
function session(playerIds: string[], matches: Match[] = [], queueEnteredAt: Record<string, string> = {}): Session {
  return { id: "s", name: "Session", format: "Doubles", courtCount: 2, playerIds, waitingQueue: playerIds, queueEnteredAt, createdAt: iso, status: "active", matches, queuedGames: [] };
}
function state(players: Player[], sessions: Session[] = []): AppState {
  return { players, sessions, activeSessionId: "s" };
}

const players = tiers.map((tier, index) => player(`p${index + 1}`, tier));
for (const [index, p] of players.entries()) {
  assert(!isPlayerTierEnabled(p, { ...filters, [tiers[index]!]: false }), `${tiers[index]} filter excludes its player`);
  assert(isPlayerTierEnabled(p, filters), `${tiers[index]} filter includes its player when enabled`);
}
console.log("PASS all six skill filters distinguish the matching tier");

const strengths = players.map((p) => getStrengthEstimate(state(players), session(players.map((x) => x.id)), p.id));
assert(strengths.every((value, index) => index === 0 || value > strengths[index - 1]!), "strength estimates must increase across six tiers");
console.log("PASS six skill levels produce ordered Auto Fill strength estimates");
const resultSession = session(players.map((p) => p.id), [match(["p1", "p2"], ["p3", "p4"])]);
assert(getStrengthEstimate(state(players, [resultSession]), resultSession, "p1") === strengths[0]! + 0.75, "a session win retains its existing strength adjustment");
assert(getStrengthEstimate(state(players, [resultSession]), resultSession, "p3") === strengths[2]! - 0.75, "a session loss retains its existing strength adjustment");
console.log("PASS completed session results retain the existing strength refinement");

const fallbackPlayers = [player("b", "beginner"), player("n", "novice"), player("h", "high-novice"), player("l", "lower-intermediate")];
const fallbackFilters: AutoFillFilters = { ...filters, beginner: true, novice: false, "high-novice": false, "lower-intermediate": false, "advanced-intermediate": false, advanced: false };
const fallbackSession = session(fallbackPlayers.map((p) => p.id));
const fallbackState = state(fallbackPlayers);
const fallback = generateAutoFill(fallbackState, fallbackSession, fallbackFilters);
assert(!("error" in fallback), "fallback should find four across tiers");
assert(fallback.teamA.concat(fallback.teamB).length === 4, "fallback proposes four players");
assert(fallback.teamA.concat(fallback.teamB).includes("b"), "enabled tier is prioritized in fallback");
console.log("PASS shortage fallback expands from selected tiers to other tiers");

const waitPlayers = ["a", "b", "c", "d", "e"].map((id) => player(id, "lower-intermediate"));
const waitSession = session(waitPlayers.map((p) => p.id), [], {
  a: "2020-01-01T00:00:00.000Z",
  b: "2019-12-31T23:00:00.000Z",
  c: "2019-12-31T22:00:00.000Z",
  d: "2019-12-31T21:00:00.000Z",
  e: "2019-12-31T20:00:00.000Z",
});
const waitResult = generateAutoFill(state(waitPlayers, [waitSession]), waitSession, filters);
assert(!("error" in waitResult) && !waitResult.teamA.concat(waitResult.teamB).includes("a"), "shortest waiter should fall outside first four when games are equal");
console.log("PASS longer queue wait breaks equal games-played candidate priority");

const mixedSkills = waitPlayers.map(p => p.id === "e" ? player("e", "advanced") : p);
for (const winnersVsLosersEnabled of [false, true]) {
  const active = { ...waitSession, winnersVsLosersEnabled };
  const proposal = generateAutoFill(state(mixedSkills, [active]), active, filters);
  assert(!("error" in proposal) && [...proposal.teamA, ...proposal.teamB].includes("e"),
    "team balance must not displace the longest-waiting eligible player");
}

const gamesPlayers = Array.from({ length: 13 }, (_, index) => player(`p${String(index).padStart(2, "0")}`, "lower-intermediate"));
const gamesSession = session(gamesPlayers.map((p) => p.id), [match(["p00", "x"], ["y", "z"])]);
const gamesResult = generateAutoFill(state(gamesPlayers, [gamesSession]), gamesSession, filters);
assert(!("error" in gamesResult) && !gamesResult.teamA.concat(gamesResult.teamB).includes("p00"), "player with an extra completed game should fall outside the top twelve when twelve have fewer games");
console.log("PASS fewer completed games remain the first candidate priority");

const eligibilityPlayers = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => player(id, "novice"));
const eligibilitySession = session(eligibilityPlayers.map((p) => p.id));
eligibilitySession.matches.push({ id: "live", sessionId: "s", courtId: "c", teamA: ["a", "b"], teamB: ["x", "y"], status: "live", startedAt: iso });
eligibilitySession.queuedGames.push({ id: "queued", sessionId: "s", teamA: ["c", "d"], teamB: ["x", "y"], createdAt: iso });
const eligibilityState = state(eligibilityPlayers, [eligibilitySession]);
const proposalBefore = JSON.stringify(eligibilityState);
const eligibilityResult = generateAutoFill(eligibilityState, eligibilitySession, filters);
assert(!("error" in eligibilityResult), "eligible players are enough for a proposal");
assert(!eligibilityResult.teamA.concat(eligibilityResult.teamB).some((id) => ["a", "b", "c", "d"].includes(id)), "live and reserved players must not be proposed");
assert(JSON.stringify(eligibilityState) === proposalBefore, "generating a proposal must not mutate stored state");
console.log("PASS live and already-reserved players are excluded and proposal generation does not commit state");

const repeatPlayers = ["a", "b", "c", "d"].map((id) => player(id, "lower-intermediate"));
const repeatSession = session(repeatPlayers.map((p) => p.id), [match(["a", "b"], ["c", "d"])]);
const repeatResult = generateAutoFill(state(repeatPlayers, [repeatSession]), repeatSession, filters);
assert(!("error" in repeatResult), "four eligible players produce a proposal");
const pairKey = (team: string[]) => [...team].sort().join("");
assert(pairKey(repeatResult.teamA) !== "ab" && pairKey(repeatResult.teamA) !== "cd", "repeat teammates should be avoided");
assert(pairKey(repeatResult.teamB) !== "ab" && pairKey(repeatResult.teamB) !== "cd", "repeat teammates should be avoided");
const repeatPairSession = session(repeatPlayers.map((p) => p.id), [
  match(["a", "b"], ["c", "d"], "A"),
  match(["a", "c"], ["b", "d"], "B"),
]);
const pairPenaltyResult = generateAutoFill(state(repeatPlayers, [repeatPairSession]), repeatPairSession, filters);
assert(!("error" in pairPenaltyResult), "repeat-penalty scenario generates a proposal");
const teamKeys = [pairKey(pairPenaltyResult.teamA), pairKey(pairPenaltyResult.teamB)].sort();
assert(JSON.stringify(teamKeys) === JSON.stringify(["ad", "bc"]), "the proposal should minimize repeated teammate and opponent pairs");
console.log("PASS teammate and opponent repeat penalties select the least-repeated split");
