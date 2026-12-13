import { balanceSelectedPlayers, generateAutoFill } from "@/app/wrenque/lib/autofill";
import * as store from "@/app/wrenque/lib/store";
import type { AppState, Match, Player, Session } from "@/app/wrenque/lib/store";
import { filterPartnerPickerPlayers } from "@/app/wrenque/lib/lock-in-partner-picker";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LockIcon, UnlockIcon } from "@/app/wrenque/components/icons";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const iso = "2026-11-11T00:00:00.000Z";
const filters = { beginner:true, novice:true, "high-novice":true, "lower-intermediate":true, "advanced-intermediate":true, advanced:true, ranked:true } as const;

function testPairsAndStorage() {
  const values = new Map<string,string>();
  Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)},addEventListener:()=>{}}});
  Object.defineProperty(globalThis,"BroadcastChannel",{configurable:true,value:undefined});
  const session=store.startSession({name:"Lock QA",courtCount:2}); assert(session,"session starts");
  assert(session.lockInPartnersEnabled === false,"new sessions default Lock-in Partners Off");
  const ids=[] as string[];
  for(let i=0;i<16;i++){const p=store.addPlayer(`Lock Player ${i}`,"lower-intermediate");assert(p,"player registers");ids.push(p.id);assert(store.checkInPlayer(p.id),"player checks in")}
  const created=store.createLockInPartner(ids[0]!,ids[1]!);assert(created.ok,"pair creates");
  assert(store.setLockInPartnersEnabled(true),"Lock-in Partners can be enabled for this session");
  const pair=store.getActiveSession(store.getSnapshot())!.lockInPartners![0]!;
  assert(pair.locked,"new pair defaults locked");
  const originalId=pair.id;
  assert(!store.createLockInPartner(ids[2]!,ids[2]!).ok,"self pair rejected");
  assert(!store.createLockInPartner(ids[0]!,ids[2]!).ok,"duplicate membership rejected");
  const beforeInvalid=[...store.getActiveSession(store.getSnapshot())!.waitingQueue];
  assert(!store.addQueuedGame({teamA:[ids[0]!,ids[2]!],teamB:[ids[1]!,ids[3]!]}).ok,"split locked pair rejected by store");
  assert(JSON.stringify(beforeInvalid)===JSON.stringify(store.getActiveSession(store.getSnapshot())!.waitingQueue),"rejected game leaves queue unchanged");
  const queued=store.addQueuedGame({teamA:[ids[0]!,ids[1]!],teamB:[ids[2]!,ids[3]!]});assert(queued.ok,"valid locked pair queues");
  assert(!store.editQueuedGame(queued.game.id,{teamA:[ids[0]!,ids[2]!],teamB:[ids[1]!,ids[3]!]}).ok,"team-changing queued edit revalidates lock");
  assert(store.setLockInPartnerLocked(pair.id,false),"unlock allows future team composition");
  assert(store.editQueuedGame(queued.game.id,{teamA:[ids[0]!,ids[1]!],teamB:[ids[2]!,ids[3]!]}).ok,"unchanged queued assignment remains editable");
  assert(store.setLockInPartnerLocked(pair.id,true),"relock after existing reservation");
  const direct=store.startGame({courtId:"court-1",teamA:[ids[0]!,ids[4]!],teamB:[ids[1]!,ids[5]!]});
  assert(!direct.ok,"direct court start rejects split locked partners");
  assert(store.startQueuedGame(queued.game.id,"court-1").ok,"grandfathered queued game can start after lock changes");
  assert(!store.editLockInPartner(pair.id,2,ids[2]!).ok,"locked pair rejects direct/stale player edits");
  assert(store.setLockInPartnerLocked(pair.id,false),"pair unlocks before editing");
  assert(!store.editLockInPartner(pair.id,2,ids[0]!).ok,"unlocked pair still rejects duplicate player membership");
  assert(store.editLockInPartner(pair.id,2,ids[2]!).ok,"unlocked pair allows player edit");
  assert(store.getActiveSession(store.getSnapshot())!.lockInPartners![0]!.id===originalId,"pair id survives edit");
  assert(store.setLockInPartnerLocked(pair.id,false),"pair unlocks");
  assert(!store.getActiveSession(store.getSnapshot())!.lockInPartners![0]!.locked,"unlock persists in snapshot");
  assert(store.setLockInPartnerLocked(pair.id,true),"pair relocks");
  assert(store.setLockInPartnersEnabled(false),"mode can be switched Off");
  assert(store.validateLockedPartnerTeams(store.getActiveSession(store.getSnapshot())!,[ids[0]!,ids[4]!],[ids[1]!,ids[5]!])===undefined,"Off disables team validation");
  assert(store.getActiveSession(store.getSnapshot())!.lockInPartners!.some((saved)=>saved.id===pair.id&&saved.locked),"Off preserves configured partnership records");
  assert(store.setLockInPartnersEnabled(true),"mode can be switched On again");
  assert(store.validateLockedPartnerTeams(store.getActiveSession(store.getSnapshot())!,[ids[0]!,ids[4]!],[ids[1]!,ids[5]!])!==undefined,"On restores team validation");
  const persisted=JSON.parse(values.get("wq.sessions")!)[0];
  assert(persisted.lockInPartnersEnabled===true && persisted.lockInPartners[0].id===originalId && persisted.lockInPartners[0].locked,"mode and pair stored in session localStorage");
  const queueBefore=[...store.getActiveSession(store.getSnapshot())!.waitingQueue];
  assert(store.removeLockInPartner(pair.id),"pair removes");
  assert(JSON.stringify(store.getActiveSession(store.getSnapshot())!.waitingQueue)===JSON.stringify(queueBefore),"removal preserves FIFO queue");
  console.log("PASS pair create/edit/lock/unlock/remove, duplicate/self rejection, stable ID, storage, and queue preservation");
}

function testDuplicatePairIdHydration() {
  const registered = new Set(["a", "b", "c", "d"]);
  const sameId = store.sanitizeLockInPartners([
    { id: "duplicate", player1Id: "a", player2Id: "b", locked: false },
    { id: "duplicate", player1Id: "c", player2Id: "d", locked: true },
  ], registered);
  assert(sameId.length === 1 && sameId[0]!.player1Id === "a" && sameId[0]!.player2Id === "b" && !sameId[0]!.locked,
    "the first valid pair wins when duplicate IDs have conflicting assignments");
  const invalidThenValid = store.sanitizeLockInPartners([
    { id: "recover", player1Id: "a", player2Id: "a", locked: true },
    { id: "recover", player1Id: "a", player2Id: "b", locked: false },
  ], registered);
  assert(invalidThenValid.length === 1 && invalidThenValid[0]!.player2Id === "b" && !invalidThenValid[0]!.locked,
    "an invalid record does not reserve its ID before a later valid record");
  const validRecords = store.sanitizeLockInPartners([
    { id: "first", player1Id: "a", player2Id: "b", locked: true },
    { id: "second", player1Id: "c", player2Id: "d", locked: false },
  ], registered);
  assert(JSON.stringify(validRecords) === JSON.stringify([
    { id: "first", player1Id: "a", player2Id: "b", locked: true },
    { id: "second", player1Id: "c", player2Id: "d", locked: false },
  ]), "distinct valid pair records remain unchanged");
  console.log("PASS duplicate pair IDs retain first valid record and preserve distinct partnerships");
}

function fixture(players: Player[], session: Session): AppState { return {players,sessions:[session],activeSessionId:session.id}; }
function testPartnerPickerExclusions() {
  const players = [
    { id: "a", name: "Twin" },
    { id: "b", name: "Zigs" },
    { id: "c", name: "Ren" },
    { id: "d", name: "Iren" },
    { id: "e", name: "Twin" },
    { id: "f", name: "Twin Two" },
  ];
  const playerBChoices = filterPartnerPickerPlayers(players, "", "a", "");
  assert(!playerBChoices.some((player) => player.id === "a"), "Player A is excluded from the second Create Pair picker");
  assert(filterPartnerPickerPlayers(players, "b", "a", "").some((player) => player.id === "b"), "a picker retains its own selected player");
  assert(filterPartnerPickerPlayers(players, "", "c", "").some((player) => player.id === "a"), "replacing Player A makes the previous choice available again");
  assert(!filterPartnerPickerPlayers(players, "b", "a", "").some((player) => player.id === "a"), "Edit Pair excludes the other member while retaining its current value");
  const allAssigned = new Set(["a", "b", "c", "d"]); // locked Row 1 and unlocked Row 2
  const newPlayer1 = filterPartnerPickerPlayers(players, "", undefined, "", allAssigned);
  const newPlayer2 = filterPartnerPickerPlayers(players, "", undefined, "", allAssigned);
  assert(newPlayer1.every((player) => !allAssigned.has(player.id)) && newPlayer2.every((player) => !allAssigned.has(player.id)), "new-row Player 1 and Player 2 exclude members of every locked or unlocked pair");
  const row1Player1 = filterPartnerPickerPlayers(players, "a", "b", "", allAssigned);
  const row1Player2 = filterPartnerPickerPlayers(players, "b", "a", "", allAssigned);
  const row2Player1 = filterPartnerPickerPlayers(players, "c", "d", "", allAssigned);
  const row2Player2 = filterPartnerPickerPlayers(players, "d", "c", "", allAssigned);
  assert(row1Player1.some((player) => player.id === "a") && row1Player2.some((player) => player.id === "b") && row2Player1.some((player) => player.id === "c") && row2Player2.some((player) => player.id === "d"), "each field retains its own selected value");
  assert(!row1Player1.some((player) => player.id === "c" || player.id === "d") && !row2Player2.some((player) => player.id === "a" || player.id === "b"), "other partnership rows are excluded in both field positions");
  const searchedNew = filterPartnerPickerPlayers(players, "", undefined, "twin", allAssigned);
  assert(!searchedNew.some((player) => player.id === "a") && searchedNew.some((player) => player.id === "e") && searchedNew.some((player) => player.id === "f"), "search cannot reveal an assigned same-name player and filters by ID");
  const afterRemoval = new Set(["c", "d"]);
  assert(filterPartnerPickerPlayers(players, "", undefined, "", afterRemoval).some((player) => player.id === "a"), "removing a partnership releases its players when no longer assigned");
  const afterReplacement = new Set(["b", "c", "d", "e"]);
  assert(filterPartnerPickerPlayers(players, "", undefined, "", afterReplacement).some((player) => player.id === "a"), "replacing a player releases the previous ID immediately");
  assert(filterPartnerPickerPlayers(players, "", undefined, "").length === players.length, "unassigned registered players remain available regardless of queue status");
  console.log("PASS global pair exclusion for both fields, locked/unlocked pairs, search, retained selections, release, and duplicate display names");
}
function testLockIconStates() {
  const locked = renderToStaticMarkup(createElement(LockIcon, { className: "h-5 w-5" }));
  const unlocked = renderToStaticMarkup(createElement(UnlockIcon, { className: "h-5 w-5" }));
  assert(locked.includes('cx="12" cy="13.8" r="1.3"'), "closed lock includes a centered keyhole");
  assert(!unlocked.includes("<circle"), "open lock body has no keyhole");
  assert(locked.includes('class="h-5 w-5"') && unlocked.includes('class="h-5 w-5"'), "both lock states use the same visible icon size");
  assert(locked.includes('stroke-width="1.75"') && unlocked.includes('stroke-width="1.75"'), "both lock states use the same stroke weight");
  console.log("PASS closed keyhole icon and plain open lock icon share dimensions and stroke weight");
}
function testAutoFillConstraintsAndAvailability() {
  const ids=Array.from({length:16},(_,i)=>`p${i}`);
  const players=ids.map((id)=>({id,name:id,skillLevel:"lower-intermediate" as const,createdAt:iso}));
  const base:Session={id:"f",name:"fixture",format:"Doubles",courtCount:2,playerIds:ids,waitingQueue:ids,queueEnteredAt:Object.fromEntries(ids.map(id=>[id,iso])),createdAt:iso,status:"active",matches:[],queuedGames:[],lockInPartnersEnabled:true,lockInPartners:[{id:"pair",player1Id:"p11",player2Id:"p12",locked:true}]};
  const original=Date.now;Date.now=()=>Date.parse(iso);
  try {
    const result=generateAutoFill(fixture(players,base),base,filters);
    assert(!("error" in result),"proposal exists with eligible locked pair");
    assert(result.teamA.includes("p11")&&result.teamA.includes("p12")||result.teamB.includes("p11")&&result.teamB.includes("p12")||!result.teamA.includes("p11")&&!result.teamB.includes("p11"),"pair crossing candidate boundary is included together or deferred");
    const unavailable={...base,matches:[{id:"live",sessionId:"f",courtId:"court-1",teamA:["p11","p15"],teamB:["p13","p14"],status:"live",startedAt:iso}] as Match[]};
    const waiting=generateAutoFill(fixture(players,unavailable),unavailable,filters);
    assert(!("error" in waiting),"remaining regular eligible players can play");
    assert(!waiting.teamA.includes("p12")&&!waiting.teamB.includes("p12"),"partner of unavailable player is not selected independently");
    const kq={...base,kingQueenTeams:[{id:"kq",name:"KQ",playerIds:["p0","p1"] as [string,string],createdAt:iso}]};
    const protectedProposal=generateAutoFill(fixture(players,kq),kq,filters);
    assert(!("error" in protectedProposal),"Auto Fill leaves enough regular players");
    assert(!protectedProposal.teamA.includes("p0")&&!protectedProposal.teamB.includes("p0")&&!protectedProposal.teamA.includes("p1")&&!protectedProposal.teamB.includes("p1"),"King & Queen members are excluded from Auto Fill");
    const splitSession={...base,playerIds:ids.slice(0,4),waitingQueue:ids.slice(0,4),lockInPartners:[{id:"pair",player1Id:"p0",player2Id:"p1",locked:true}]};
    const split=generateAutoFill(fixture(players.slice(0,4),splitSession),splitSession,filters);
    assert(!("error" in split),"four-player proposal exists");
    assert(split.teamA.includes("p0")&&split.teamA.includes("p1")||split.teamB.includes("p0")&&split.teamB.includes("p1"),"Auto Fill never separates locked partners");

    const boundaryPlayers=Array.from({length:12},(_,i)=>({id:`a${String(i+1).padStart(2,"0")}`,name:`A${String(i+1).padStart(2,"0")}`,skillLevel:"lower-intermediate" as const,createdAt:iso}))
      .concat(Array.from({length:12},(_,i)=>({id:`z${String(i+1).padStart(2,"0")}`,name:`Z${String(i+1).padStart(2,"0")}`,skillLevel:"lower-intermediate" as const,createdAt:iso})));
    const boundaryIds=boundaryPlayers.map(player=>player.id);
    const boundaryPairs=Array.from({length:12},(_,i)=>({id:`boundary-${i}`,player1Id:`a${String(i+1).padStart(2,"0")}`,player2Id:`z${String(i+1).padStart(2,"0")}`,locked:true}));
    const boundarySession:Session={...base,playerIds:boundaryIds,waitingQueue:boundaryIds,queueEnteredAt:Object.fromEntries(boundaryIds.map(id=>[id,iso])),lockInPartners:boundaryPairs};
    const boundaryResult=generateAutoFill(fixture(boundaryPlayers,boundarySession),boundarySession,filters);
    assert(!("error" in boundaryResult),"the 24-player / 12-pair boundary case still produces a match");
    const boundarySelected=[...boundaryResult.teamA,...boundaryResult.teamB];
    assert(boundarySelected.length===4,"boundary proposal contains exactly four players");
    for(const pair of boundaryPairs){
      const selectedCount=boundarySelected.filter(id=>id===pair.player1Id||id===pair.player2Id).length;
      assert(selectedCount===0||selectedCount===2,"boundary proposal never separates a locked pair");
    }

    const tierPlayers:Player[]=[
      ...["n1","n2","n3","n4"].map(id=>({id,name:id,skillLevel:"novice" as const,createdAt:iso})),
      ...["a1","a2","a3","a4"].map(id=>({id,name:id,skillLevel:"advanced" as const,createdAt:iso})),
    ];
    const tierIds=tierPlayers.map(player=>player.id);
    const tierSession:Session={...base,playerIds:tierIds,waitingQueue:tierIds,lockInPartners:[{id:"cross-tier",player1Id:"n1",player2Id:"a1",locked:true}]};
    const noviceOnly={...filters,beginner:false,novice:true,"high-novice":false,"lower-intermediate":false,"advanced-intermediate":false,advanced:false};
    const crossTierResult=generateAutoFill(fixture(tierPlayers,tierSession),tierSession,noviceOnly);
    assert(!("error" in crossTierResult),"cross-tier fallback finds a legal match when a selected-tier pair consumes a candidate");
    const crossTierSelected=[...crossTierResult.teamA,...crossTierResult.teamB];
    assert(crossTierSelected.includes("n1")===crossTierSelected.includes("a1"),"fallback does not split a cross-tier locked pair");

    const preferenceSession:Session={...base,playerIds:tierIds,waitingQueue:tierIds,lockInPartners:[]};
    const preferred=generateAutoFill(fixture(tierPlayers,preferenceSession),preferenceSession,noviceOnly);
    assert(!("error" in preferred),"valid selected-tier candidate group is found");
    assert([...preferred.teamA,...preferred.teamB].every(id=>id.startsWith("n")),"cross-tier fallback is not used when selected tiers can form a legal match");

    const impossiblePlayers=tierPlayers.slice(0,3);
    const impossibleIds=impossiblePlayers.map(player=>player.id);
    const impossibleSession:Session={...base,playerIds:impossibleIds,waitingQueue:impossibleIds,lockInPartners:[{id:"impossible",player1Id:"n1",player2Id:"a1",locked:true}]};
    const impossible=generateAutoFill(fixture(impossiblePlayers,impossibleSession),impossibleSession,noviceOnly);
    assert("error" in impossible,"impossible match returns a recoverable error instead of an invalid proposal");
    const offSession={...splitSession,lockInPartnersEnabled:false};
    assert(store.validateLockedPartnerTeams(offSession,["p0","p2"],["p1","p3"])===undefined,"Off mode removes store team restrictions");
    assert(!("error" in generateAutoFill(fixture(players.slice(0,4),offSession),offSession,filters)),"Auto Fill remains available with partnership constraints Off");
    assert(store.validateLockedPartnerTeams({...offSession,lockInPartnersEnabled:true},["p0","p2"],["p1","p3"])!==undefined,"On mode enforces the same partnership");
    const kqWithMode=balanceSelectedPlayers(fixture(players.slice(0,4),{...splitSession,lockInPartnersEnabled:true}),{...splitSession,lockInPartnersEnabled:true},ids.slice(0,4));
    const kqWithoutMode=balanceSelectedPlayers(fixture(players.slice(0,4),offSession),offSession,ids.slice(0,4));
    assert(JSON.stringify(kqWithMode)===JSON.stringify(kqWithoutMode),"King & Queen balancing is independent of Lock-in Partners mode");
  } finally {Date.now=original}
  console.log("PASS locked pair team constraint, unavailable partner exclusion, and bounded-pool pairing");
}

testPairsAndStorage();
testDuplicatePairIdHydration();
testPartnerPickerExclusions();
testLockIconStates();
testAutoFillConstraintsAndAvailability();
console.log("Passed 4/4 Lock-in Partners acceptance groups");
