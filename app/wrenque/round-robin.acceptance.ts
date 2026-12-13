import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { circleSchedule, validSchedule } from "./lib/round-robin";

for (const n of [4,5,6,7,8,10,12,16,20,24,300]) {
  const ids = Array.from({length:n}, () => randomUUID());
  const rounds = circleSchedule(ids);
  assert.deepEqual(rounds,circleSchedule(ids));
  assert(validSchedule({id:randomUUID(),rounds},ids));
  const pairs = new Set<string>(), byes = new Set<string>();
  for (const round of rounds) {
    const playing = round.games.flat();
    assert.equal(playing.length,new Set(playing).size);
    for (const pair of round.games) {
      const key = [...pair].sort().join("/");
      assert(!pairs.has(key)); pairs.add(key);
    }
    if (round.bye) {assert(!playing.includes(round.bye));assert(!byes.has(round.bye));byes.add(round.bye);}
    assert.equal(round.games.length,Math.floor(n/2));
  }
  assert.equal(rounds.length,n-1+n%2);assert.equal(pairs.size,n*(n-1)/2);assert.equal(byes.size,n%2?n:0);
  rounds[0]!.games[0]![0]=rounds[0]!.games[0]![1];
  assert(!validSchedule({id:randomUUID(),rounds},ids));
  console.log(n,"teams passed",pairs.size,"matches");
}

const memory = new Map<string,string>(); let fail=false;
Object.defineProperty(globalThis,"window",{value:{addEventListener(){},localStorage:{
 getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{if(fail)throw Error("storage unavailable");memory.set(k,v)},removeItem:(k:string)=>memory.delete(k)
}}});
Object.defineProperty(globalThis,"BroadcastChannel",{value:undefined});
async function lifecycle(){
 const s=await import("./lib/store");
 s.startSession({name:"Disposable",courtCount:1});
 assert(s.activateTournamentRegistration().ok);
 const session=()=>s.getActiveSession(s.getSnapshot())!;
 const review=()=>JSON.stringify(session().tournament);
 const start=(token=review())=>s.startTournament(session().id,token);
 assert.match(start()!,/four/);
 const stale=review();
 for(let i=0;i<4;i++)assert(s.registerTournamentTeam({name:"Pair "+i,player1:{kind:"new",name:"Player A"+i,skillLevel:3},player2:{kind:"new",name:"Player B"+i,skillLevel:3}}).ok);
 assert.match(start(stale)!,/changed/);
 fail=true;assert.match(start()!,/saved/);fail=false;
 const registration=s.getSnapshot();
 const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
 for(const accept of [false,true]){
 s.enableServerOperationalPersistence({venueId:randomUUID(),venueName:"QA",version:3,controllerGeneration:2,snapshot:registration,write:async()=>accept?{ok:true,version:4}:{ok:false,state:"unauthorized",message:"Transferred"}});
 assert.equal(start(),null);assert.equal(session().tournament?.lifecycle,"registration");assert(start());await tick();
 assert.equal(session().tournament?.lifecycle,accept?"round-robin":"registration");
 if(accept){assert(!s.deactivateTournamentRegistration(session().id).ok);assert(!s.removeTournamentTeam(session().tournament!.teams[0]!.id));assert(!s.activateTournamentRegistration().ok);assert(start());}
 s.disableServerOperationalPersistence();
 }
 console.log("PASS store eligibility, stale review, local failure, server refusal and ack, duplicate start and roster locking");
}
lifecycle().catch(e=>{console.error(e);process.exitCode=1});
