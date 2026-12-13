import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { generateAutoFill } = require(path.resolve('app/wrenque/lib/autofill.ts'));
const resultsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'wrenque-fairness-'));
console.log('QA evidence directory', resultsDirectory);
const write=(file,value)=>fs.writeFileSync(path.join(resultsDirectory,file),JSON.stringify(value));
const base=Date.UTC(2026,0,1), iso=t=>new Date(base+t*60000).toISOString();
const tiers=['beginner','novice','high-novice','lower-intermediate','advanced-intermediate','advanced'];
const filters=mask=>Object.fromEntries([...tiers.map((k,i)=>[k,!!(mask&(1<<i))]),['ranked',true]]);
const configs=[[63,0,0],[15,0,0],[63,1,0],[63,0,1],[15,1,0],[15,0,1],[63,1,1],[15,1,1]];
const cases=[], bugs=[], durations=[10,15,20,30,0], sizes=[1,4,5,7,8,12,13,16,24,32,48,64,100,100], courts=[1,1,1,2,2,2,2,2,3,4,6,8,6,10];
function setup(n,c){
 const players=Array.from({length:n},(_,i)=>({id:'p'+String(i).padStart(3,'0'),name:'Player '+i,skillLevel:tiers[i%6],createdAt:iso(0)}));
 const ids=players.map(p=>p.id);
 const s={id:'qa',name:'QA',status:'active',format:'Doubles',courtCount:c,createdAt:iso(0),playerIds:[...ids],waitingQueue:[...ids],queueEnteredAt:Object.fromEntries(ids.map(id=>[id,iso(0)])),queuedGames:[],matches:[]};
 return {players,s,state:{players,sessions:[s],activeSessionId:s.id},ids};
}
const pick=(x,mask)=>generateAutoFill(x.state,x.s,filters(mask));
const team=p=>p.error?[]:[...p.teamA,...p.teamB];
function test(id,ok,evidence){cases.push({id,ok,...(!ok?{evidence}:{})});}
Date.now=()=>base+6000000;
for(let mask=1;mask<=63;mask++){
 const x=setup(24,3), legal=x.players.filter(p=>filters(mask)[p.skillLevel]).map(p=>p.id);
 const selected=team(pick(x,mask)); test('filter-'+mask,selected.length===4&&selected.every(id=>legal.includes(id)),selected);
}
for(let n=1;n<=13;n++)for(const mix of [false,true]){
 const x=setup(n,2);x.s.socialMixerEnabled=mix;const selected=team(pick(x,63));
 test('size-'+n+'-mixer-'+mix,new Set(selected).size===(n<4?0:4),selected);
}
for(let c=0;c<8;c++)for(let locks=0;locks<3;locks++){
 const x=setup(8,2),[mask,w,m]=configs[c];Object.assign(x.s,{socialMixerEnabled:!!m,winnersVsLosersEnabled:!!w,lockInPartnersEnabled:!!locks,lockInPartners:locks?[{id:'l',locked:true,player1Id:x.ids[0],player2Id:x.ids[1]}]:[]});
 if(locks===2){x.s.playerIds=x.ids.slice(1);x.s.waitingQueue=x.ids.slice(1);}
 const p=pick(x,mask),sel=team(p);test('C'+(c+1)+'-lock-'+locks,sel.length===4&&new Set(sel).size===4&&(!locks||!sel.some(id=>x.ids.slice(0,2).includes(id))||[p.teamA,p.teamB].some(t=>t.includes(x.ids[0])&&t.includes(x.ids[1])))&&sel.every(id=>x.s.playerIds.includes(id)),p);
}
for(const skill of ['beginner','advanced']) for(const c of [0,2,3,6]){
 const x=setup(5,1);x.players.forEach((p,i)=>p.skillLevel=i===0?skill:skill==='advanced'?'beginner':'advanced');
 x.s.queueEnteredAt[x.ids[0]]=iso(-30);x.s.socialMixerEnabled=!!configs[c][2];x.s.winnersVsLosersEnabled=!!configs[c][1];
 const selected=team(pick(x,63)),ok=selected.includes(x.ids[0]);test('oldest-isolated-'+skill+'-C'+(c+1),ok,selected);
 if(!ok)bugs.push({fixture:'oldest-isolated',c:c+1,skills:x.players.map(p=>p.skillLevel),queue:x.s.waitingQueue,entry:x.s.queueEnteredAt,history:[],selected,repeat:JSON.stringify(team(pick(x,63)))===JSON.stringify(selected)});
}
write('cases.json',cases);write('fairness-repro.json',bugs);
const summaries=[], stream=fs.createWriteStream(path.join(resultsDirectory,'trajectories.ndjson'));
function simulate(seed,d,c,lock,horizon,profile,arrivals){
 let rnd=seed>>>0; const rand=()=>((rnd=(1664525*rnd+1013904223)>>>0)/4294967296);
 const n=sizes[d], cap=courts[d], x=setup(n,cap), s=x.s,[mask,w,m]=configs[c];
 const distribution=seed%6;
 for(let i=0;i<n;i++){if(distribution===0)x.players[i].skillLevel='novice';if(distribution===1||distribution===2)x.players[i].skillLevel=i%5?tiers[distribution===1?0:5]:tiers[i%6];if(distribution===3)x.players[i].skillLevel=i?'advanced':'beginner'; if(distribution===4)x.players[i].skillLevel=i?'beginner':'advanced';if(i%9===0)x.players[i].name='Twin';}
 Object.assign(s,{socialMixerEnabled:!!m,winnersVsLosersEnabled:!!w,lockInPartnersEnabled:!!lock,lockInPartners:lock?[{id:'l',locked:true,player1Id:x.ids[0],player2Id:x.ids[1]}]:[]});
 if(n<2)s.lockInPartners=[];
 const stats=x.ids.map((id,i)=>({id,skill:x.players[i].skillLevel,arrival:arrivals&&i>=4?Math.floor(rand()*horizon*.65):0,entered:0,waits:[],games:0,miss:0,maxMiss:0,eligibleWait:0,longest:0,spell:0}));
 if(lock===2&&n>=2)stats[1].arrival=horizon+1;
 stats.forEach(p=>p.entered=p.arrival);
 const events=[], times=[], gaps=[], spreads=[], pairs=new Set();let busy=0,idle=0,failed=0,completed=0,now=0;
 const live=new Map(), lookup=new Map(stats.map(p=>[p.id,p]));
 while(now<=horizon){
 Date.now=()=>base+now*60000;
 for(const [court,g] of live)if(g.end===now){g.match.status='completed';g.match.completedAt=iso(now);g.match.winner=g.win;for(const id of team(g.match)){const p=lookup.get(id);p.games++;p.entered=now;}live.delete(court);completed++;}
 const occupied=new Set([...live.values()].flatMap(g=>team(g.match)));
 const arrived=stats.filter(p=>p.arrival<=now);
 s.playerIds=arrived.map(p=>p.id);s.waitingQueue=arrived.filter(p=>!occupied.has(p.id)).map(p=>p.id);s.queueEnteredAt=Object.fromEntries(arrived.map(p=>[p.id,iso(p.entered)]));
 function mandatory(){let pool=arrived.filter(p=>!occupied.has(p.id));if(lock&&n>=2&&!x.ids.slice(0,2).every(id=>pool.some(p=>p.id===id)))pool=pool.filter(p=>!x.ids.slice(0,2).includes(p.id));return pool;}
 if(now<horizon)for(let court=0;court<cap;court++)if(!live.has(court)){
 const eligible=mandatory();if(eligible.length<4)break;
 const start=performance.now(),p=pick(x,mask);times.push(performance.now()-start);const ids=team(p);
 if(!ids.length){failed++;break;}
 if(new Set(ids).size!==4||ids.some(id=>!eligible.some(v=>v.id===id)))throw Error('invalid selection '+JSON.stringify({seed,d,c,now,ids}));
 const selectedTier=eligible.filter(v=>filters(mask)[v.skill]); const selectedOnly=ids.every(id=>selectedTier.some(p=>p.id===id));
 const pool=selectedOnly?selectedTier:eligible;
 for(const pl of pool){if(ids.includes(pl.id)){pl.miss=0;pl.waits.push(now-pl.entered);pl.spell=0;}else pl.maxMiss=Math.max(pl.maxMiss,++pl.miss);}
 const minutes=profile||[10,15,20,30][Math.floor(rand()*4)];
 const match={id:'g'+events.length,sessionId:s.id,courtId:'court-'+(court+1),status:'live',startedAt:iso(now),teamA:p.teamA,teamB:p.teamB};
 for(const t of [p.teamA,p.teamB])pairs.add(t.slice().sort().join(':'));
 const strength=t=>t.reduce((a,id)=>a+tiers.indexOf(lookup.get(id).skill),0);gaps.push(Math.abs(strength(p.teamA)-strength(p.teamB)));
 const rates=ids.map(id=>{const games=s.matches.filter(g=>g.status==='completed'&&team(g).includes(id));return (1+games.filter(g=>(g.winner==='A'?g.teamA:g.teamB).includes(id)).length)/(2+games.length);});spreads.push(Math.max(...rates)-Math.min(...rates));
 const win=(seed+court+now)%3?'A':'B';live.set(court,{match,end:now+minutes,win});s.matches.push(match);ids.forEach(id=>occupied.add(id));events.push([now,court,p.teamA,p.teamB,minutes,win]);
 }
 if(now===horizon)break;
 let next=Math.min(horizon,...[...live.values()].map(g=>g.end),...stats.filter(p=>p.arrival>now).map(p=>p.arrival));const dt=next-now;
 for(const p of mandatory()){p.eligibleWait+=dt;p.longest=Math.max(p.longest,p.spell+=dt);}
 if(mandatory().length>=4)idle+=(cap-live.size)*dt;
 busy+=live.size*dt;now=next;
 }
 stream.write(JSON.stringify({seed,d:d+1,c:c+1,lock,horizon,profile,arrivals,events,stats})+'\n');
 summaries.push({seed,d:d+1,c:c+1,lock,horizon,cap,busy,idle,failed,completed,unique:pairs.size,times,gaps,spreads,waits:stats.flatMap(p=>p.waits),first:stats.flatMap(p=>p.waits.slice(0,1)),maxEligible:Math.max(...stats.map(p=>p.longest)),games:stats.map(p=>p.games),warn:stats.filter(p=>p.maxMiss>=2).length,high:stats.filter(p=>p.maxMiss>=3).length});
}
for(let i=0;i<1000;i++){
 const d=i<70?i%14:[1,2,3,4][i%4];simulate(10001+i,d,i%8,Math.floor(i/8)%3,[30,60,120,240,480][i%5],durations[Math.floor(i/5)%5],i%3===0);
}
// Paired baselines: same initial state, arrivals, fixed court durations and outcome rule per seed.
for(let d=0;d<14;d++)for(let c=0;c<8;c++)simulate(80001+d,d,c,0,120,15,false);
stream.end();write('metrics.json',summaries);
console.log('cases',cases.length,'failed',cases.filter(v=>!v.ok).length,'simulations',summaries.length,'completed',summaries.reduce((a,v)=>a+v.completed,0));
