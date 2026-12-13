import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AppState } from "./lib/store";

const storage = new Map<string,string>();
Object.defineProperty(globalThis, "window", {value: { addEventListener() {}, localStorage: {
  getItem: (key:string) => storage.get(key) ?? null,
  setItem: (key:string, value:string) => storage.set(key,value),
  removeItem: (key:string) => storage.delete(key),
}}});
Object.defineProperty(globalThis,"BroadcastChannel",{value:undefined});

async function run() {
  const store = await import("./lib/store");
  const session = () => store.getActiveSession(store.getSnapshot())!;
  const tick = () => new Promise(resolve => setTimeout(resolve,0));
  store.startSession({name:"Exit QA",courtCount:2});
  const register = () => {
    assert(store.activateTournamentRegistration().ok);
    for (let i=0; i<4; i++) {
      const players=store.getSnapshot().players;
      const player=(index:number) => players[index] ? {kind:"saved" as const,playerId:players[index].id} :
        {kind:"new" as const,name:"Partner "+index,skillLevel:3 as const};
      assert(store.registerTournamentTeam({name:"Team "+i,player1:player(i*2),player2:player(i*2+1)}).ok);
    }
    assert.equal(store.startTournament(session().id,JSON.stringify(session().tournament)),null);
    const t=session().tournament!;
    assert(t.lifecycle==="round-robin");
    return t;
  };
  const first=register();
  const snapshot=store.getSnapshot();
  const end=()=>store.endOfficialTournament(session().id,JSON.stringify(session().tournament));
  for(const outcome of ["conflict","unauthorized","offline"] as const) {
    store.enableServerOperationalPersistence({venueId:randomUUID(),actorId:randomUUID(),controllerGeneration:2,
      venueName:"QA",version:4,snapshot,write:async()=>({ok:false,state:outcome,message:"Rejected QA write"})});
    assert(end().ok);
    assert(!end().ok);
    await tick();
    assert.deepEqual(session().tournament,first);
    assert.equal(session().tournamentArchives,undefined);
    assert.equal(store.getOperationalSyncStatus().state,outcome);
    store.disableServerOperationalPersistence();
  }
  let acknowledged: AppState | undefined;
  const context={venueId:randomUUID(),actorId:randomUUID(),controllerGeneration:3,venueName:"QA",version:4};
  store.enableServerOperationalPersistence({...context,snapshot,write:async(next,version)=>{
    acknowledged=next;return {ok:true,version:version+1};
  }});
  assert(end().ok);await tick();
  assert.equal(session().tournamentArchives![0]!.canceledMatchIds.length,6);
  assert(!end().ok);assert(store.applyTournamentAction(first.schedule.id,{kind:"start",r:1,g:1,court:1}));
  assert(store.applyTournamentAction(first.schedule.id,{kind:"finish",r:1,g:1,court:1,started:123,a:11,b:7}));
  assert(acknowledged);
  store.disableServerOperationalPersistence();
  store.enableServerOperationalPersistence({...context,snapshot:acknowledged,write:async(_,v)=>({ok:true,version:v+1})});
  assert.equal(session().tournamentArchives![0]!.termination.actor,context.actorId);
  store.disableServerOperationalPersistence();
  // Local path: archive one tournament, then initialize and complete a second.
  assert(end().ok);
  const next=register();
  assert.notEqual(next.schedule.id,first.schedule.id);
  for(const [r,round] of next.schedule.rounds.entries()) for(const [g] of round.games.entries()){
    const target={r:r+1,g:g+1,court:1};
    assert.equal(store.applyTournamentAction(next.schedule.id,{kind:"start",...target}),null);
    const live=session().tournament!;
    assert(live.lifecycle==="round-robin");
    const started=live.play!.records[[next.schedule.id,r+1,g+1].join("/")]!.started;
    assert.equal(store.applyTournamentAction(next.schedule.id,{kind:"finish",...target,started,a:11,b:3}),null);
  }
  assert(end().ok);
  const archives=session().tournamentArchives!;
  assert.equal(archives.length,2);
  assert.equal(archives[0]!.termination.lifecycle,"force-ended");
  assert.equal(archives[1]!.termination.lifecycle,"completed");
  assert.equal(archives[1]!.canceledMatchIds.length,0);
  assert.equal(archives[1]!.termination.completed,6);
  assert.equal(session().matches.length,0);
  assert.equal(session().status,"active");
  console.log("PASS rejected saves, concurrent submissions, unplayed cancellation, stale start, hydration, new schedule and completed exit");
}
run().catch(error=>{console.error(error);process.exitCode=1});
