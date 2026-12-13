import { defaultRules, type Rules } from "../lib/tournament-play";
export default function ScoringRules({value=defaultRules,onChange}:{value?:Rules;onChange:(v:Rules)=>void}){
  return <fieldset className="space-y-2 rounded-xl border border-wq-border p-3"><legend className="px-1 font-semibold">Tournament scoring rules</legend>
    {(["target","margin"] as const).map(k=><div key={k} className="flex flex-wrap items-center gap-2"><span>{k==="target"?"Target points":"Win by"}</span>{(k==="target"?[11,15,21]:[1,2]).map(n=><button key={n} type="button" aria-pressed={value[k]===n} className={"wq-btn "+(value[k]===n?"wq-btn-soft":"wq-btn-ghost")} onClick={()=>onChange({...value,[k]:n})}>{n}</button>)}</div>)}
    <p className="text-sm text-wq-ink-soft">One game per match · No score cap</p>
  </fieldset>;
}
