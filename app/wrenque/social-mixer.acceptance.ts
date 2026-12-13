import assert from "node:assert/strict";
import { balanceSelectedPlayers, generateAutoFill, sessionPartnerships, type AutoFillFilters } from "./lib/autofill";
import { addQueuedGame, startQueuedGame, completeGame, enableServerOperationalPersistence, disableServerOperationalPersistence, startSession, getActiveSession, getSnapshot, removeQueuedGame, setSocialMixerEnabled, type AppState, type Match, type Player, type Session } from "./lib/store";

const iso = "2026-01-01T00:00:00Z";
const filters: AutoFillFilters = { beginner:true, novice:true, "high-novice":true, "lower-intermediate":true, "advanced-intermediate":true, advanced:true, ranked:true };
const roster = Array.from({length:20}, (_,i): Player => ({id:String.fromCharCode(97+i),name:String.fromCharCode(97+i),skillLevel:"novice",createdAt:iso}));
const ids = roster.slice(0,4).map(p=>p.id);
function fixture(players = ids): Session {
  return {id:"session", name:"Mixer", format:"Doubles", createdAt:iso, courtCount:2, status:"active", playerIds:players, waitingQueue:[...players], matches:[], queuedGames:[], socialMixerEnabled:true};
}
const state = (s: Session): AppState => ({players:roster, sessions:[s], activeSessionId:s.id});
function propose(s: Session, f=filters) {
  const result = generateAutoFill(state(s),s,f);
  assert.ok(!("error" in result));
  return result;
}
function historyMatch(id: string, a: string[], b: string[]): Match {
  return {id,sessionId:"session",courtId:"court-1",startedAt:iso,completedAt:iso,status:"completed",winner:"A",teamA:a,teamB:b};
}
const s=fixture();
const shape=(p: {teamA:string[];teamB:string[]})=>[p.teamA.slice().sort().join(""),p.teamB.slice().sort().join("")].sort().join("/");
assert.equal(shape(propose({...s,socialMixerEnabled:false})),"ab/cd");
const seen=new Set<string>();
for(let i=0;i<3;i++){
  const game=propose(s);
  seen.add(shape(game));
  const record=historyMatch(String(i),game.teamA,game.teamB);
  s.matches.push(record);
}
assert.equal(seen.size,3);
assert.ok(seen.has(shape(propose(s))));
s.matches.push(historyMatch("extra",["b","a"],["d","c"]),{...historyMatch("extra2",["a","b"],["c","d"]),winner:"B"});
assert.notEqual(shape(propose(s)),"ab/cd");
const equalTotals=fixture();
for (const [pair,count] of [["ab",4],["ac",2],["bd",2],["ad",4],["bc",4]] as const) {
  for (let i=0;i<count;i++) {
    equalTotals.matches.push({...historyMatch(pair+i,[...pair],["former-1","former-2"]),winner:i%2?"A":"B"});
  }
}
assert.equal(shape(propose(equalTotals)),"ac/bd","equal combined repeats prefer the smaller individual maximum");
const locked={...s,lockInPartnersEnabled:true,lockInPartners:[{id:"lock",player1Id:"a",player2Id:"b",locked:true}]};
assert.equal(shape(propose(locked)),"ab/cd");
const fair=fixture([...ids,"e"]);
fair.queueEnteredAt=Object.fromEntries(fair.playerIds.map(id=>[id,id==="a"?iso:"2026-02-01T00:00:00Z"]));
assert.ok(shape(propose(fair)).includes("a"));
const skillState=state(fair);
skillState.players=roster.map(p=>p.id==="a"?{...p,skillLevel:"advanced"}:p);
assert.ok(!shape(generateAutoFill(skillState,fair,{...filters,advanced:false}) as ReturnType<typeof propose>).includes("a"));
const wvl={...s,winnersVsLosersEnabled:true};
assert.deepEqual([...propose(wvl).teamA,...propose(wvl).teamB].sort(),ids);
const tournament: Session={...s,tournament:{schemaVersion:2,lifecycle:"registration",teams:[],nextTeamNumber:1}};
assert.deepEqual(propose(tournament),propose({...tournament,socialMixerEnabled:false}));
assert.deepEqual(balanceSelectedPlayers(state(s),s,ids),balanceSelectedPlayers(state(s),{...s,socialMixerEnabled:false},ids));
const previous=JSON.stringify(s);
assert.deepEqual(propose(s),propose(s)); assert.equal(JSON.stringify(s),previous);
assert.equal(sessionPartnerships(fixture()).size,0);
const life=fixture();
life.queuedGames=[{id:"q",sessionId:life.id,createdAt:iso,teamA:["a","b"],teamB:["c","d"]}];
const pairs=sessionPartnerships(life);
assert.equal(pairs.get('["a","b"]'),1);
life.queuedGames=[];assert.equal(sessionPartnerships(life).size,0);
const match=historyMatch("m",["b","a"],["c","d"]);
life.matches=[{...match,status:"live"}];assert.deepEqual(sessionPartnerships(life),pairs);
life.matches=[match];assert.deepEqual(sessionPartnerships(life),pairs);
life.matches=[{...match,teamA:["a","c"],teamB:["b","d"]}];assert.ok(!sessionPartnerships(life).has('["a","b"]'));
life.matches=[{...match,status:"voided"}];assert.equal(sessionPartnerships(life).size,0);
const values=new Map<string,string>([["wq.players",JSON.stringify(roster)],["wq.activeSessionId","session"],["wq.sessions",JSON.stringify([{...fixture(),socialMixerEnabled:undefined}])]]);
Object.defineProperty(globalThis,"window",{value:{localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)},addEventListener:()=>{}}});
Object.defineProperty(globalThis,"BroadcastChannel",{value:undefined});
const active=()=>getActiveSession(getSnapshot())!;
assert.equal(active().socialMixerEnabled,false);
const original=active(); assert.ok(setSocialMixerEnabled(true));
assert.deepEqual(active(),{...original,socialMixerEnabled:true});
assert.equal(JSON.parse(values.get("wq.sessions")!)[0].socialMixerEnabled,true);
const manual=addQueuedGame({teamA:["a","b"],teamB:["c","d"]});assert.ok(manual.ok);
assert.deepEqual(sessionPartnerships(active()),pairs);
const committed=active();assert.ok(setSocialMixerEnabled(false));assert.deepEqual(active(),{...committed,socialMixerEnabled:false});
assert.ok(removeQueuedGame(active().queuedGames[0]!.id));
assert.ok(addQueuedGame({teamA:["a","b"],teamB:["c","d"]}).ok);
const started=startQueuedGame(active().queuedGames[0]!.id,"court-1");
assert.ok(started.ok);
assert.equal(active().queuedGames.length,0);
assert.deepEqual(sessionPartnerships(active()),pairs);
assert.ok(completeGame(started.match.id,"A"));
assert.deepEqual(sessionPartnerships(active()),pairs);
const large=fixture(roster.map(p=>p.id)); large.matches=[...s.matches];
for(const enabled of [false,true]){
  large.socialMixerEnabled=enabled;
  const start=performance.now();for(let i=0;i<15;i++) propose(large);
  console.log(enabled?"ON":"OFF",(performance.now()-start).toFixed(0),"ms / 15 previews, 20 players");
}
console.log("Social Mixer acceptance passed");

async function testSnapshotRecovery() {
  let saved: AppState | null = null;
  const options = {
    venueId:"11111111-1111-4111-8111-111111111111", venueName:"SM QA", controllerGeneration:1,
    write: async (snapshot: AppState, version: number) => {
      saved = structuredClone(snapshot);
      return {ok:true as const,version:version+1};
    },
  };
  enableServerOperationalPersistence({...options,snapshot:null,version:0});
  assert.ok(startSession({name:"SM recovery",courtCount:1}));
  assert.ok(setSocialMixerEnabled(true));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(active().socialMixerEnabled,true);
  assert.ok(saved);
  disableServerOperationalPersistence();
  enableServerOperationalPersistence({...options,snapshot:saved,version:2});
  assert.equal(active().socialMixerEnabled,true);
  disableServerOperationalPersistence();
  console.log("PASS versioned session snapshot write and recovery");
}
testSnapshotRecovery().catch(error=>{console.error(error);process.exitCode=1;});
