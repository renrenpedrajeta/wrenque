"use client";

import PikolQrModal, {CourtConnections,useCourtConnections} from "./pikol-qr-modal";
import {PikolLiveScore,ScoreStatus,Handoff} from "./pikol-live-score";
import {gameKey} from "../lib/pikol-tournament";
import ScoringRules from "./scoring-rules";
import { cancelReasons, defaultRules, validFinal, progress } from "../lib/tournament-play";
import { useState, useEffect, useSyncExternalStore } from "react";
import Modal from "./modal";
import { LockIcon, PencilIcon, CheckCircleIcon } from "./icons";
import { applyTournamentAction, subscribe, getOperationalSyncStatus, getCourts, type Session, type Player, type TournamentTeam } from "../lib/store";
import { roundRobinMatchId, type Schedule } from "../lib/round-robin";

export default function RoundRobinDashboard({ session, schedule, teams, players }: {
  session: Session; schedule: Schedule; teams: TournamentTeam[]; players: Player[];
}) {
  const [selected, select] = useState<number | null>(null);
  const roster = new Map(teams.map(t => [t.id,t]));
  const names = new Map(players.map(p => [p.id,p.name]));
  const enabled=!!session.pikolScoreIntegrationEnabled;
  const pairing=useCourtConnections(enabled?session:null);
  const [qr,setQr]=useState("");
  const courts = getCourts(session);
  const play = session.tournament?.lifecycle === "round-robin" ? session.tournament.play : undefined;
  const records = play?.records ?? {};
  const standings=teams.map(team=>{
    let won=0,lost=0,diff=0;
    for(const [key,v] of Object.entries(records)){
      if(v.status!=="completed")continue;
      const [,r,g]=key.split("/");
      const side=schedule.rounds[Number(r)-1]!.games[Number(g)-1]!.indexOf(team.id);
      if(side<0)continue;
      if(v.winner===team.id)won++;else lost++;
      diff+=side===0?v.a-v.b:v.b-v.a;
    }
    return {team,won,lost,diff};
  }).sort((a,b)=>b.won-a.won||b.diff-a.diff||a.team.teamNumber-b.team.teamNumber);
  const stats = progress(schedule,play);
  const {total,completed,live,scheduled} = stats;
  const current = stats.round;
  const sync = useSyncExternalStore(subscribe,getOperationalSyncStatus,getOperationalSyncStatus);
  const busy = sync.mode === "server" && sync.state !== "saved";
  const [rules,setRules] = useState(defaultRules);
  const [configure,setConfigure] = useState(false);
  const [dialog,setDialog] = useState<{kind:"start"|"finish"|"cancel"|"correct";revision?:number;r:number;g:number;court:number;started:number}|null>(null);
  const [menu,setMenu] = useState<string|null>(null);
  const [historyId,setHistoryId] = useState<string|null>(null);
  const [reason,setReason] = useState("");
  const [explanation,setExplanation] = useState("");
  const events=(id:string)=>play?.audit?.filter(e=>e.match===id) ?? [];
  const [scores,setScores] = useState(["",""]);
  const [error,setError] = useState("");
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{if(!live)return;const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer)},[live]);
  const teamNames=(id:string)=>roster.get(id)!.playerIds.map(pid=>names.get(pid)).join(" & ");
  const activeOn=(court:number)=>Object.entries(records).find(([,v])=>v.status==="live" && v.court===court);
  const available=courts.filter(c=>!activeOn(c.number));
  const pair=dialog && schedule.rounds[dialog.r-1]?.games[dialog.g-1];
  const record=dialog && records[roundRobinMatchId(schedule,dialog.r,dialog.g)];
  const showDialog=dialog && pair && (dialog.kind==="start"?!record:dialog.kind==="correct"?record?.status==="completed" && dialog.revision===events(roundRobinMatchId(schedule,dialog.r,dialog.g)).length:record?.status==="live" && record.started===dialog.started);
  const score=(i:number)=>/^\d+$/.test(scores[i]??"")?Number(scores[i]):NaN;
  const valid=!!play && validFinal(score(0),score(1),play.rules);
  const elapsed=(start:number)=>{const sec=Math.max(0,Math.floor((now-start)/1000));return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")};
  function submit() {
    if(!dialog)return;
    if(enabled && (dialog.kind==="finish" || dialog.kind==="cancel") && (!pairing.ready || pairing.rows.some(row=>row.court==="court-"+dialog.court))){
      setDialog(null);return;
    }
    const msg=applyTournamentAction(schedule.id,dialog.kind==="start"?{...dialog,kind:"start"}:
      dialog.kind==="cancel"?{...dialog,kind:"cancel",reason,explanation}:
      dialog.kind==="correct"?{...dialog,kind:"correct",revision:dialog.revision!,reason,a:score(0),b:score(1)}:
      {...dialog,kind:"finish",a:score(0),b:score(1)});
    setError(msg??"");
  }
  function matchCards(r: number, queue = false) {
    const round = schedule.rounds[r]!;
    return <>
      <p className="my-3 text-sm text-wq-ink-soft">Round {r+1} of {schedule.rounds.length} · {queue ? round.games.filter((_,i)=>!records[roundRobinMatchId(schedule,r+1,i+1)]).length : round.games.length} {queue ? "scheduled matches" : "matches"}</p>
      {round.games.map((pair,g) => { const id=roundRobinMatchId(schedule,r+1,g+1); const v=records[id]; if(queue && v)return null; return <article key={roundRobinMatchId(schedule,r+1,g+1)} className="mt-3 rounded-xl border border-wq-border p-4">
        <header className="flex items-center justify-between"><span className="wq-badge wq-badge-soft">Round {r+1} · Game {g+1}</span><LockIcon className="h-4 w-4 text-wq-purple-deep" /></header>
        <div className="my-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-y border-wq-border py-3">
          {pair.map((id,i) => { const t=roster.get(id)!; return <div key={id} className={i ? "col-start-3 row-start-1" : "row-start-1"}>
            <div className="mb-1 text-sm text-wq-ink-soft">Team {i ? "B" : "A"} — {t.name || "Team "+t.teamNumber}</div>
            <div className="flex flex-wrap gap-1">{t.playerIds.map(pid=><span key={pid} className="rounded-md bg-wq-purple-soft px-2 py-1 text-sm">{names.get(pid)}</span>)}</div>
          </div>; })}
          <span className="col-start-2 row-start-1 text-xs text-wq-ink-mute">VS</span>
        </div>
        {v?.status==="completed" ? <div><strong className="text-green-700">Winner: {teamNames(v.winner)}</strong><p>Completed · {v.a}–{v.b} (A–B) · Court {v.court}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">{events(id).some(e=>e.after) && <span className="wq-badge wq-badge-soft">Result corrected</span>}
          <button className="wq-btn wq-btn-ghost" onClick={()=>setHistoryId(id)}>View History</button>
          <details><summary className="wq-btn wq-btn-ghost cursor-pointer">Options</summary><button className="wq-btn wq-btn-ghost" disabled={busy} onClick={()=>{setError("");setReason("");setScores([String(v.a),String(v.b)]);setDialog({kind:"correct",r:r+1,g:g+1,court:v.court,started:v.started,revision:events(id).length})}}><PencilIcon className="h-4 w-4"/>Edit Result</button></details></div></div> : v ? <span>Live · Court {v.court}</span> : <div className="flex justify-between">{queue && <button disabled={busy || !play || !available.length} className="wq-btn wq-btn-primary" onClick={()=>{setError("");setDialog({kind:"start",revision:events(id).length,r:r+1,g:g+1,court:available[0]!.number,started:0})}}>Start</button>}<span>Scheduled match</span></div>}
      </article>})}
      {round.bye && <aside className="mt-3 rounded-lg bg-wq-purple-soft p-3"><strong>{roster.get(round.bye)?.name} — Bye</strong><p className="text-sm">Resting this round</p></aside>}
    </>;
  }

  return <>
    {enabled&&pairing.error&&<p role="alert">{pairing.error}</p>}
    {enabled&&qr&&<CourtConnections.Provider value={pairing.rows}><PikolQrModal key={qr+(pairing.rows.find(row=>row.court===qr)?.ref||"")} session={session} court={qr} update={pairing.update} onClose={()=>setQr("")}/></CourtConnections.Provider>}
    <section className="wq-card p-5"><div className="flex justify-between"><h2 className="wq-title">Live Courts</h2><span>{available.length} courts available</span></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">{courts.map(c=>{const entry=activeOn(c.number);
      const access=enabled?pairing.rows.find(row=>row.court===c.id):undefined;
      const owner=access?.status==="approved"?access:null;
      const held=enabled&&!owner?pairing.suspended?.find(item=>item.court===c.id)?.match:undefined;
      return <div key={c.id} className="rounded-xl border border-wq-border p-3"><div className="flex items-center justify-between gap-2"><strong>{c.name}</strong>{enabled&&<button className="wq-btn wq-btn-soft text-xs" onClick={()=>setQr(c.id)}>{access?(owner?"✓ ":"Review · ")+access.name:"Connect QR"}</button>}</div>{entry ? (()=>{const [id,v]=entry;const [,r,g]=id.split("/");const key=gameKey(id,v.started);const paused=held?.id===key?held:null;const sides=schedule.rounds[Number(r)-1]!.games[Number(g)-1]!;return <div className="space-y-2 py-2"><b className="wq-badge wq-badge-live">{owner||paused?<ScoreStatus score={owner?.match||paused||undefined}/>:"Live"}</b>{!access && paused?.status!=="result_pending" && <button aria-label={"Options for Court "+c.number} aria-expanded={menu===id} className="wq-btn wq-btn-ghost float-right" onClick={()=>setMenu(menu===id?null:id)}>⋮</button>}
        {!access && menu===id && <button className="wq-btn wq-btn-ghost" disabled={busy} onClick={()=>{setMenu(null);setReason(cancelReasons[0]);setExplanation("");setError("");setDialog({kind:"cancel",r:Number(r),g:Number(g),court:c.number,started:v.started})}}>Cancel Match</button>}
        <p>Round {r} · Game {g}</p><p className="rounded-lg bg-green-50 p-2">Team A · {teamNames(sides[0])}</p><p className="rounded-lg bg-amber-50 p-2">Team B · {teamNames(sides[1])}</p>{enabled&&(!pairing.ready||access?.status==="pending")?<p>Checking umpire access…</p>:owner?<PikolLiveScore key={key} access={owner} session={session} matchId={key}/>:<>
        {paused&&<Handoff score={paused} session={session} court={c.id} onConnect={()=>setQr(c.id)}/>}
        {(!paused||paused.manual||paused.status==="assigned"||paused.winner!==null&&paused.status!=="result_pending")&&<>
        {!paused&&<p>Duration {elapsed(v.started)}</p>}<button className="wq-btn wq-btn-primary" disabled={busy} onClick={()=>{setError("");setScores(["",""]);setDialog({kind:"finish",r:Number(r),g:Number(g),court:c.number,started:v.started})}}>Finish Game</button></>}</>}</div>})() : <div className="mt-3 flex flex-col items-center gap-1 text-sm text-green-700"><CheckCircleIcon className="h-5 w-5" />Available</div>}</div>})}</div>
    </section>
    <section className="wq-card p-5"><div className="flex justify-between"><h2 className="wq-title">Tournament Status</h2><span className="wq-badge wq-badge-soft">{current<0?"Round Robin Completed":"Round Robin Active"}</span></div>
      <dl className="my-4 grid grid-cols-3 gap-3">{[["Completed",completed],["Live",live],["Scheduled",scheduled]].map(([k,v])=><div key={k}><dt className="text-sm text-wq-ink-soft">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
      <div className="flex justify-between border-t border-wq-border pt-3 text-sm"><span>Round Robin progress</span><span>{completed} / {total} · {Math.round(100*completed/total)}%</span></div><div role="progressbar" aria-label="Round Robin progress" aria-valuenow={Math.round(100*completed/total)} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-wq-purple-soft"><div className="h-full bg-wq-purple" style={{width:100*completed/total+"%"}} /></div>
    </section>
    {completed>0&&<section className="wq-card p-5"><h2 className="wq-title">Round Robin standings</h2>
      <p className="text-sm text-wq-ink-soft">Confirmed games · Wins, then point difference</p>
      <table className="mt-3 w-full text-left text-sm"><thead><tr><th>Team</th><th>Wins</th><th>Losses</th><th>+/−</th></tr></thead>
      <tbody>{standings.map(({team,won,lost,diff})=><tr key={team.id} className="border-t border-wq-border"><td className="py-2">{team.name||"Team "+team.teamNumber}</td><td>{won}</td><td>{lost}</td><td>{diff>0?"+":""}{diff}</td></tr>)}</tbody></table>
    </section>}
    <section className="wq-card p-5"><div className="flex justify-between"><h2 className="wq-title">Game Queue</h2><button className="wq-btn wq-btn-ghost" onClick={()=>select(0)}>View Schedule</button></div>{!play && <button className="wq-btn wq-btn-soft" onClick={()=>{setError("");setConfigure(true)}}>Configure scoring rules</button>}{current>=0 ? matchCards(current,true) : <p>All Round Robin results are confirmed.</p>}</section>
    {configure && !play && <Modal title="Tournament scoring rules" onClose={()=>setConfigure(false)}><ScoringRules value={rules} onChange={setRules}/><p role="status">{error || (busy && sync.message)}</p><div className="mt-4 flex justify-end gap-2"><button className="wq-btn wq-btn-ghost" onClick={()=>setConfigure(false)}>Cancel</button><button className="wq-btn wq-btn-primary" disabled={busy} onClick={()=>setError(applyTournamentAction(schedule.id,{kind:"configure",rules})??"")}>Confirm Rules</button></div></Modal>}
    {dialog && showDialog && pair && <Modal title={dialog.kind==="start"?"Start Tournament Match":dialog.kind==="cancel"?"Cancel Tournament Match?":dialog.kind==="correct"?"Edit Tournament Result":"Finish Tournament Match"} onClose={()=>setDialog(null)} widthClassName="max-w-xl">
      <p>{dialog.kind!=="start" && "Court "+dialog.court+" · "}Round {dialog.r} · Game {dialog.g}</p>
      {dialog.kind==="correct" && record?.status==="completed" && <p className="my-3 rounded-lg bg-wq-purple-soft p-3">Previously recorded result · {teamNames(pair[0])} {record.a} – {record.b} {teamNames(pair[1])}</p>}
      <div className="my-4 grid grid-cols-2 gap-3">{pair.map((id,i)=><section key={id} className="min-w-0 rounded-xl border border-wq-border p-3">
        <strong style={{color:i?"#94691d":"#3F8F5F",borderBottom:"3px solid "+(i?"#D9A441":"#3F8F5F")}}>Team {i?"B":"A"}</strong><p>{teamNames(id)}</p>
        {(dialog.kind==="finish" || dialog.kind==="correct") && <><input type="number" min={0} step={1} aria-label={"Team "+(i?"B":"A")+" final score"} value={scores[i]} className="my-3 w-full rounded-lg border border-wq-border p-2 text-center text-3xl" onChange={e=>setScores(scores.map((v,j)=>i===j?e.target.value:v))}/><div className="flex justify-center gap-2">{[-1,1].map(delta=><button key={delta} aria-label={(delta<0?"Decrease ":"Increase ")+(i?"B":"A")} className="wq-btn wq-btn-ghost" onClick={()=>setScores(scores.map((v,j)=>i===j?String(Math.max(0,(Number(v)||0)+delta)):v))}>{delta<0?"−":"+"}</button>)}</div></>}
      </section>)}</div>
      {dialog.kind==="start" ? <fieldset><legend>Select an available court</legend>{courts.map(c=><label key={c.id} className="my-1 flex gap-2 rounded-lg border border-wq-border p-2"><input type="radio" name="court" disabled={!!activeOn(c.number)} checked={dialog.court===c.number} onChange={()=>setDialog({...dialog,court:c.number})}/>{c.name} · {activeOn(c.number)?"Occupied":"Available"}</label>)}</fieldset> :
        dialog.kind==="cancel" ? <div className="space-y-3"><p>This match will return to the Game Queue and Court {dialog.court} will become available. No win, loss or official result will be recorded.</p>
        <label className="block">Reason for cancellation<select className="block w-full rounded-lg border border-wq-border p-2" value={reason} onChange={e=>setReason(e.target.value)}>{cancelReasons.map(v=><option key={v}>{v}</option>)}</select></label>
        {reason==="Other" && <label>Explanation<input className="block w-full rounded-lg border border-wq-border p-2" value={explanation} maxLength={500} onChange={e=>setExplanation(e.target.value)}/></label>}</div> :
        <><p>Scoring rules: {play?.rules.target} points · Win by {play?.rules.margin}</p><p aria-live="polite" className="my-2 font-semibold">{valid ? "Winner: "+teamNames(pair[score(0)>score(1)?0:1])+" · "+score(0)+"–"+score(1) : "Enter a valid final score for both teams."}</p></>}
      {dialog.kind==="correct" && <>{valid && record?.status==="completed" && record.winner!==pair[score(0)>score(1)?0:1] && <p className="my-2 text-amber-700">This correction changes the official winning team.</p>}
        <label>Reason for correction<textarea className="block w-full rounded-lg border border-wq-border p-2" value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label></>}
      <p role="status">{error || (busy && sync.message)}</p><div className="mt-4 flex justify-end gap-2"><button className="wq-btn wq-btn-ghost" onClick={()=>setDialog(null)}>{dialog.kind==="cancel"?"Go Back":"Cancel"}</button><button className="wq-btn wq-btn-primary" disabled={busy || (dialog.kind==="start"?!!activeOn(dialog.court):dialog.kind==="cancel"?reason==="Other" && !explanation.trim():!valid || (dialog.kind==="correct" && (!reason.trim() || (record?.status==="completed" && record.a===score(0) && record.b===score(1)))))} onClick={submit}>{dialog.kind==="start"?"Start on Court "+dialog.court:dialog.kind==="cancel"?"Cancel Match":dialog.kind==="correct"?"Save Correction":"Confirm Result"}</button></div>
    </Modal>}
    {historyId && (()=>{const v=records[historyId];if(v?.status!=="completed")return null;const edits=events(historyId).filter(e=>e.after);const original=edits[0]?.before ?? v;
      return <Modal title="Result History" onClose={()=>setHistoryId(null)}><p>Round {historyId.split("/")[1]} · Game {historyId.split("/")[2]} · Court {v.court}</p><div className="my-3 rounded-lg bg-wq-purple-soft p-3">Current official result · {v.a}–{v.b} · Winner: {teamNames(v.winner)}</div>
        <section className="mb-4 max-h-[50dvh] overflow-y-auto overscroll-contain" aria-label="Correction history">
          <h3 className="font-semibold">Correction history</h3>
          <ol className="ml-5 list-decimal space-y-3 pl-2">
            {edits.slice().reverse().map(event => event.before.status === "completed" && event.after?.status === "completed" && (
              <li key={event.id} className="rounded-lg border border-wq-border p-3">
                <strong>Result corrected</strong>
                <p>{event.before.a}–{event.before.b} → {event.after.a}–{event.after.b}</p>
                <p>Previous winner: {teamNames(event.before.winner)}</p>
                <p>Corrected winner: {teamNames(event.after.winner)}</p>
                <p className="break-words">Reason: {event.reason}</p>
                <p className="break-words text-sm text-wq-ink-soft">Corrected by: {event.actor}</p>
                <time className="text-sm" dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleString()}</time>
              </li>
            ))}
            {original.status === "completed" && <li className="rounded-lg border border-wq-border p-3">
              <strong>Original result recorded</strong>
              <p>{original.a}–{original.b} · Winner: {teamNames(original.winner)}</p>
              <p className="text-sm text-wq-ink-soft">Original recorder not recorded</p>
              <time className="text-sm" dateTime={new Date(original.finished).toISOString()}>{new Date(original.finished).toLocaleString()}</time>
            </li>}
          </ol>
        </section>
        <button className="wq-btn wq-btn-primary" onClick={()=>setHistoryId(null)}>Close history</button></Modal>})()}
    {selected !== null && !showDialog && !historyId && <Modal title="Round Robin Schedule" widthClassName="max-w-3xl" onClose={()=>select(null)}>
      <p className="text-sm">{teams.length} teams · {schedule.rounds.length} rounds · {total} matches</p>
      <nav aria-label="Schedule rounds" className="my-3 flex flex-wrap gap-1">{schedule.rounds.map((_,i)=><button key={i} aria-pressed={selected===i} className={"wq-btn "+(selected===i?"wq-btn-soft":"wq-btn-ghost")} onClick={()=>select(i)}>Round {i+1} · {current<0 || i<current?"Completed":i===current?"Current":"Upcoming"}</button>)}</nav>
      {matchCards(selected)}<p className="mt-4 text-sm text-wq-ink-soft">Official schedule · Matches locked</p>
    </Modal>}
  </>;
}
