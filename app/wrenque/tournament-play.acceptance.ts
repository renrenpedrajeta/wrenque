import assert from "node:assert/strict";
import { validFinal, defaultRules, validPlay } from "./lib/tournament-play";
import { randomUUID } from "node:crypto";
for(const target of [11,15,21] as const)for(const margin of [1,2] as const){
  const rules={target,margin};
  for(const [a,b] of [[target,0],[target,target-margin],[target+margin,target]]) {
    assert.equal(validFinal(a!,b!,rules),a===target || margin===2);
    assert.equal(validFinal(b!,a!,rules),a===target || margin===2);
  }
  for(const [a,b] of [[target,target],[target-1,0],[target+1,0],[-1,target],[target,1.5],[target,NaN]])assert(!validFinal(a!,b!,rules));
}
const mem=new Map<string,string>();
Object.defineProperty(globalThis,"window",{value:{addEventListener(){},localStorage:{getItem:(k:string)=>mem.get(k)??null,setItem:(k:string,v:string)=>mem.set(k,v),removeItem:(k:string)=>mem.delete(k)}}});
Object.defineProperty(globalThis,"BroadcastChannel",{value:undefined});
async function test(){
 const s=await import("./lib/store");
 s.startSession({name:"Execution QA",courtCount:2});assert(s.activateTournamentRegistration().ok);
 for(let i=0;i<5;i++)assert(s.registerTournamentTeam({name:"Team "+i,player1:{kind:"new",name:"A"+i,skillLevel:3},player2:{kind:"new",name:"B"+i,skillLevel:3}}).ok);
 const session=()=>s.getActiveSession(s.getSnapshot())!;
 assert.equal(s.startTournament(session().id,JSON.stringify(session().tournament)),null);
 const active=session().tournament!;assert(active.lifecycle==="round-robin");
 const id=active.schedule.id;
 const exec=(action:Parameters<typeof s.applyTournamentAction>[1])=>s.applyTournamentAction(id,action);
 const snapshot=s.getSnapshot();
 const start={kind:"start" as const,r:1,g:1,court:1};
 assert(exec({...start,r:2}));assert.equal(exec(start),null);assert(exec(start));assert(exec({...start,g:2}));assert.equal(exec({...start,g:2,court:2}),null);
 const t=session().tournament!;assert(t.lifecycle==="round-robin");
 const first=t.play!.records[id+"/1/1"]!;
 const finish={...start,kind:"finish" as const,started:first.started,a:7,b:11};
 assert(exec({...finish,court:2}));assert(exec({...finish,started:first.started+1}));assert(exec({...finish,a:12,b:7}));
 assert(!validPlay(t.schedule,{...t.play,records:{...t.play!.records,[id+"/1/2"]:first}},2));
 assert.equal(exec(finish),null);assert(exec(finish));assert(exec({...start,r:2}));
 const complete=session().tournament!;assert(complete.lifecycle==="round-robin");
 assert(complete.play!.records[id+"/1/1"]!.status==="completed");
 const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
 for(const rejection of ["unauthorized","conflict","offline"] as const){
 let reject=false;
 s.enableServerOperationalPersistence({venueId:randomUUID(),venueName:"QA",version:7,controllerGeneration:3,snapshot,write:async(_snapshot,version)=>reject?{ok:false,state:rejection,message:"QA refusal"}:{ok:true,version:version+1}});
 assert.equal(exec(start),null);await tick();
 const live=session().tournament!;assert(live.lifecycle==="round-robin");const record=live.play!.records[id+"/1/1"]!;
 reject=true;assert.equal(exec({...finish,started:record.started}),null);await tick();
 assert.equal(s.getOperationalSyncStatus().state,rejection);assert.deepEqual(session().tournament,live);assert(exec({...finish,started:record.started}));s.disableServerOperationalPersistence();
 }
 for(const kind of ["cancel","correct"] as const){
   let reject=false;
   s.enableServerOperationalPersistence({actorId:randomUUID(),venueId:randomUUID(),venueName:"Recovery QA",version:12,controllerGeneration:4,snapshot,write:async(_,v)=>reject?{ok:false,state:"conflict",message:"Stale QA revision"}:{ok:true,version:v+1}});
   assert.equal(exec(start),null);await tick();
   const play=()=>{const t=session().tournament!; assert(t.lifecycle==="round-robin");return t.play!};
   const key=id+"/1/1";const started=play().records[key]!.started;
   const cancel={...start,kind:"cancel" as const,started,reason:"Other",explanation:"Incorrect assignment"};
   assert(exec({...cancel,explanation:" "}));
   if(kind==="correct"){assert.equal(exec({...finish,started}),null);await tick()}
   const correct={...finish,kind:"correct" as const,started,a:11,b:7,reason:"Score sheet",revision:0};
   const before=play();reject=true;assert.equal(exec(kind==="cancel"?cancel:correct),null);await tick();assert.deepEqual(play(),before);
   s.disableServerOperationalPersistence();
 }
 const corrective={...finish,kind:"correct" as const,reason:"Transposed",revision:0,a:11,b:7};
 // Use an acknowledged adapter for repeated cancellation/restart and revisions.
 s.enableServerOperationalPersistence({actorId:randomUUID(),venueId:randomUUID(),venueName:"Recovery",version:1,controllerGeneration:1,snapshot,write:async(_,v)=>({ok:true,version:v+1})});
 const liveRecord=()=>{const t=session().tournament!;assert(t.lifecycle==="round-robin");return t.play!.records[id+"/1/1"]!};
 assert.equal(exec(start),null);await tick();
 for(const [i,court] of [1,2].entries()){
   const old=liveRecord();const cancel={...start,kind:"cancel" as const,started:old.started,court:old.court,reason:"Incorrect match started",explanation:""};
   assert.equal(exec(cancel),null);await tick();assert(exec(cancel));assert(exec({...start,r:2}));assert(exec(start));
   assert.equal(exec({...start,court,revision:i+1}),null);await tick();assert(liveRecord().started>old.started);assert(exec({...finish,started:old.started,court:old.court}));
 }
 const old=liveRecord();assert.equal(exec({...finish,started:old.started,court:2}),null);await tick();
 const correction={...corrective,court:2,started:old.started,revision:2};
 assert(exec({...correction,reason:" "}));assert(exec({...correction,a:7,b:11}));assert.equal(exec(correction),null);await tick();assert(exec(correction));assert.equal(exec({...correction,b:8,revision:3}),null);await tick();
 s.disableServerOperationalPersistence();
 const legacy=structuredClone(snapshot);const legacyTournament=legacy.sessions.find(v=>v.id===legacy.activeSessionId)!.tournament!;assert(legacyTournament.lifecycle==="round-robin");delete legacyTournament.play;
 s.enableServerOperationalPersistence({venueId:randomUUID(),venueName:"QA",version:1,controllerGeneration:1,snapshot:legacy,write:async(_,v)=>({ok:true,version:v+1})});
 assert(exec(start));assert.equal(exec({kind:"configure",rules:defaultRules}),null);await tick();assert(exec({kind:"configure",rules:defaultRules}));assert.equal(exec(start),null);await tick();assert.equal(session().matches.length,0);
 console.log("PASS all six scoring formats, legacy setup, occupied courts, strict rounds, delayed results, duplicate operations and three rejected server completions");
}
test().catch(e=>{console.error(e);process.exitCode=1});
