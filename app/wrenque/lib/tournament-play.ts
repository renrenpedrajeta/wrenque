import { roundRobinMatchId, type Schedule } from "./round-robin";

export type Rules = { target: 11 | 15 | 21; margin: 1 | 2 };
export const defaultRules: Rules = { target: 11, margin: 2 };
type Assignment = { court: number; started: number };
export type Execution = Assignment & ({ status: "live" } | {
  status: "completed"; finished: number; a: number; b: number; winner: string;
});
export const cancelReasons = ["Incorrect match started","Incorrect court selected","Match interruption","Other"] as const;
export type RecoveryEvent = {
  id: string; match: string; at: number; actor: string; generation: number | null;
  reason: string; explanation: string; before: Execution; after: Execution | null;
};
export type TournamentPlay = { rules: Rules; records: Record<string, Execution>; audit?: RecoveryEvent[] };

export function validRules(r: unknown): r is Rules {
  const rules = r as Rules | null;
  return !!rules && [11,15,21].includes(rules.target) && [1,2].includes(rules.margin);
}
export function validFinal(a: number, b: number, rules: Rules) {
  return Number.isSafeInteger(a) && Number.isSafeInteger(b) && Math.min(a,b) >= 0 &&
    a !== b && Math.max(a,b) === (rules.margin === 1 ? rules.target : Math.max(rules.target, Math.min(a,b) + 2));
}
export function progress(schedule: Schedule, play?: TournamentPlay) {
  const records = play?.records ?? {};
  const values = Object.values(records);
  const completed = values.filter(v=>v.status === "completed").length;
  const live = values.length-completed;
  const total = schedule.rounds.reduce((sum,r)=>sum+r.games.length,0);
  const round = schedule.rounds.findIndex((r,i)=>r.games.some((_,g)=>records[roundRobinMatchId(schedule,i+1,g+1)]?.status !== "completed"));
  return {round, total, completed, live, scheduled: total-live-completed};
}

// A valid official round already guarantees disjoint teams and players. All
// started matches must follow a completed prefix of rounds.
export function validPlay(schedule: Schedule, raw: unknown, courts: number): raw is TournamentPlay {
  const play = raw as TournamentPlay | null;
  if (!play || !validRules(play.rules) || !play.records || typeof play.records !== "object" || Array.isArray(play.records)) return false;
  let unfinished = false, count = 0;
  const occupied = new Set<number>();
  for (const [r,round] of schedule.rounds.entries()) {
    let done = 0;
    for (const [g,pair] of round.games.entries()) {
      const id = roundRobinMatchId(schedule,r+1,g+1);
      if (!Object.hasOwn(play.records,id)) continue;
      const v = play.records[id];
      if (!v || unfinished || !Number.isInteger(v.court) || v.court < 1 || v.court > courts || !Number.isSafeInteger(v.started) || v.started <= 0) return false;
      count++;
      if (v.status === "live") {
        if (Object.keys(v).some(key => !["status","court","started"].includes(key)) || occupied.has(v.court)) return false;
        occupied.add(v.court);
      } else if (v.status === "completed" && validFinal(v.a,v.b,play.rules) && v.winner === pair[v.a>v.b?0:1] && Number.isSafeInteger(v.finished) && v.finished>=v.started) done++;
      else return false;
    }
    if (done !== round.games.length) unfinished = true;
  }
  if (count !== Object.keys(play.records).length) return false;
  if (play.audit === undefined) return true;
  if (!Array.isArray(play.audit)) return false;
  const ids = new Set<string>();
  const last = new Map<string,RecoveryEvent>();
  for (const e of play.audit) {
    if (!e || typeof e.match !== "string" || !e.before || !e.actor || typeof e.reason !== "string" || !e.reason.trim() ||
      typeof e.explanation !== "string" || !e.id || ids.has(e.id) || !Number.isSafeInteger(e.at) || e.at < e.before.started) return false;
    const [tid,r,g] = e.match.split("/");
    const pair = schedule.rounds[Number(r)-1]?.games[Number(g)-1];
    if (tid !== schedule.id || !pair || roundRobinMatchId(schedule,Number(r),Number(g)) !== e.match) return false;
    const previous = last.get(e.match);
    if (previous?.after && !sameResult(previous.after,e.before)) return false;
    if (previous && !previous.after && e.before.started <= previous.before.started) return false;
    if (e.after === null) {
      if (e.before.status !== "live" || !cancelReasons.some(v=>v===e.reason) || (e.reason==="Other" && !e.explanation.trim())) return false;
    } else {
      if (e.before.status!=="completed" || e.after?.status!=="completed" || e.before.started!==e.after.started ||
        e.before.finished!==e.after.finished || e.before.court!==e.after.court || e.at<e.before.finished ||
        (e.before.a===e.after.a && e.before.b===e.after.b)) return false;
      for(const v of [e.before,e.after]) if (!validFinal(v.a,v.b,play.rules) || v.winner!==pair[v.a>v.b?0:1]) return false;
    }
    ids.add(e.id); last.set(e.match,e);
  }
  for(const [key,e] of last) {
    const record=play.records[key];
    if(e.after ? !record || !sameResult(e.after,record) : record && record.started<=e.before.started) return false;
  }
  return true;
}

function sameResult(a: Execution,b: Execution) {
  return a.status==="completed" && b.status==="completed" && a.a===b.a && a.b===b.b &&
    a.winner===b.winner && a.started===b.started && a.finished===b.finished && a.court===b.court;
}
