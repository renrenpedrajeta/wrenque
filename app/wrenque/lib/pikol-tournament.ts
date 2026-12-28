import {
  applyTournamentAction,
  getActiveSession,
  getSnapshot,
  type Session,
  type AppState,
} from "./store";
import type { Score } from "./local-pairing-client";
import { roundRobinMatchId } from "./round-robin";

export function gameKey(id: string, started: number) {
  return id.replaceAll("/", "_") + "_" + started;
}

export function scheduledGames(session: Session, state: AppState) {
  const t = session.tournament;
  if (t?.lifecycle !== "round-robin" || !t.play)
    return { matches: [], settled: [] };
  const teams = new Map(t.teams.map((team) => [team.id, team]));
  const players = new Map(state.players.map((p) => [p.id, p.name]));
  // Each court has at most one active game. Bound the polling payload even
  // when a large schedule has thousands of completed results.
  const lastFinished = new Map<number,{started:number;key:string}>();
  function settle(id:string,record:{court:number;started:number}) {
    if ((lastFinished.get(record.court)?.started??0)<record.started)
      lastFinished.set(record.court,{started:record.started,key:gameKey(id,record.started)});
  }
  for(const event of t.play.audit??[])if(!event.after)settle(event.match,event.before);
  const rules = t.play.rules;
  const matches = Object.entries(t.play.records).flatMap(([id, v]) => {
    const matchId = gameKey(id, v.started);
    if (v.status !== "live") {
      settle(id,v);
      return [];
    }
    const [, r, g] = id.split("/");
    const sides = t.schedule.rounds[Number(r) - 1]!.games[Number(g) - 1]!.map(
      (key) => teams.get(key)!,
    );
    return [
      {
        court: "court-" + v.court,
        matchId,
        tournament: {
          round: Number(r),
          game: Number(g),
          ...rules,
          names: sides.map((team) => team.name || "Team " + team.teamNumber),
        },
        teams: sides.map((team) =>
          team.playerIds.map((player) => ({
            id: player,
            name: players.get(player),
          })),
        ),
      },
    ];
  });
  return { matches, settled:Array.from(lastFinished.values(),v=>v.key) };
}

export function confirmScheduled(score: Score) {
  const t = getActiveSession(getSnapshot())?.tournament;
  if (t?.lifecycle !== "round-robin" || !score.tournament) return false;
  const { round: r, game: g } = score.tournament;
  const id = roundRobinMatchId(t.schedule, r, g);
  const record = t.play?.records[id];
  if (
    !record ||
    record.status !== "live" ||
    gameKey(id, record.started) !== score.id
  )
    return false;
  const [a, b] = score.scores;
  const error = applyTournamentAction(t.schedule.id, {
    kind: "finish",
    r,
    g,
    court: record.court,
    started: record.started,
    a,
    b,
  });
  if (error) throw new Error(error);
  return true;
}
