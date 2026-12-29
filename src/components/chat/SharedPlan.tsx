import { useState } from "react"
import { emptyPlan, evaluate, shift, suggest, type Entry, type Plan } from "../../utils/sharedPlan"
import type { Goal } from "../../types"

function summary(plan:Plan) {
  const {left,gap,problems}=evaluate(plan)
  return [left===null?"Time unknown":left+" min left",gap===null?"Savings gap unknown":"Gap $"+(gap/100).toFixed(2),...problems].join(" · ")
}
function read(key:string):Plan|null {
  try {
    const raw=localStorage.getItem(key)
    if(!raw) return emptyPlan
    const p=JSON.parse(raw)
    if(p.version!==1 || !Array.isArray(p.entries) || p.entries.some((t:Entry)=>typeof t.id!=="string"||typeof t.title!=="string"||typeof t.source!=="string"||typeof t.kind!=="string")) return null
    evaluate(p)
    return p
  } catch {return null}
}

export function SharedPlan({user,source,goals,model}:{user:string,source:string,goals:Goal[],model:string}) {
  const key="aven.shared.v1."+encodeURIComponent(user)
  const [initial]=useState(()=>read(key))
  const [plan,setPlan]=useState(initial??emptyPlan)
  const [undo,setUndo]=useState<Plan>()
  const [warning,warn]=useState(!initial)
  const [a,A]=useState<number|null>(null)
  const [b,B]=useState<number|null>(null)
  const [rate,R]=useState<number|null>(null)
  function save(next:Plan){
    setUndo(plan)
    setPlan(next)
    try {localStorage.setItem(key,JSON.stringify(next));warn(false)} catch {warn(true)}
  }
  function edit(t:Entry,patch:Partial<Entry>){
    return {...plan,entries:plan.entries.map(x=>x.id===t.id?{...x,...patch}:x)}
  }
  function add(title:string,id:string=crypto.randomUUID()){
    if(!title.trim()||plan.entries.some(x=>x.id===id))return
    save({...plan,entries:[...plan.entries,{id,title,source,kind:"task",minutes:null,original:null,
      due:null,after:null,cents:null,done:false,actual:null,completed:null}]})
  }
  function number(label:string,value:number|null,set:(n:number|null)=>void,min=0){
    return <label className="block">{label} <input className="w-24 rounded bg-white/70 p-1" type="number" min={min} step={1} value={value??""}
      onChange={e=>{const v=e.target.valueAsNumber;if(!e.target.value)set(null);else if(Number.isSafeInteger(v)&&v>=min&&v<=100000000)set(v)}}/></label>
  }
  return <details className="fixed bottom-3 left-3 z-40 max-h-[80vh] w-fit max-w-[94vw] overflow-auto rounded-2xl bg-white/95 p-3 text-sm text-slate-800 shadow-lg">
    <summary className="cursor-pointer">Shared plan</summary>
    <div className="grid max-w-sm gap-3 p-2 [&_button]:rounded-lg [&_button]:bg-indigo-100 [&_button]:p-2">
      <details><summary>Model information</summary><p className="break-all">Last reply this session · {model||"None yet"}</p></details>
      <p>Local to this simulated profile. Enter free time after protected blocks. Blank means unknown. Totals do not guarantee a schedule.</p>
      {warning&&<p role="alert">Storage unavailable or invalid. Changes may be temporary.</p>}
      {number("Free minutes / week",plan.weekly,weekly=>save({...plan,weekly}))}
      {number("Weeks",plan.weeks,weeks=>save({...plan,weeks:weeks??1}),1)}
      {number("Starting USD cents",plan.balance,balance=>save({...plan,balance}),-100000000)}
      {number("Savings target in cents",plan.target,target=>save({...plan,target}))}
      <strong>{summary(plan)}</strong>
      <form onSubmit={e=>{e.preventDefault();add(String(new FormData(e.currentTarget).get("title")));e.currentTarget.reset()}}>
        <input name="title" required aria-label="New shared task" placeholder="Task or commitment"/><button>Add task</button>
      </form>
      {goals.map(g=><button key={g.id} disabled={plan.entries.some(t=>t.id===g.id)} onClick={()=>add(g.title,g.id)}>Link {g.title}</button>)}
      <label><input type="checkbox" checked={plan.personal} onChange={()=>save({...plan,personal:!plan.personal})}/> Learn from completed tasks</label>
      {plan.entries.map(t=>{
        const s=suggest(plan,t)
        return <details key={t.id} className="rounded-xl bg-indigo-50 p-2">
          <summary>{t.done?"✓ ":""}{t.title} · {t.minutes??"?"} min</summary>
          <small className="break-all">{t.source}</small>
          <label className="block">Title <input value={t.title} onChange={e=>save(edit(t,{title:e.target.value}))}/></label>
          <label className="block">Kind <input value={t.kind} onChange={e=>save(edit(t,{kind:e.target.value}))}/></label>
          {number("Original minutes",t.original,original=>save(edit(t,{original,minutes:original})))}
          {number("Planned minutes",t.minutes,minutes=>save(edit(t,{minutes})))}
          {number("Net cents (expense negative)",t.cents,cents=>save(edit(t,{cents})),-100000000)}
          <label className="block">Due <input type="date" value={t.due??""} onChange={e=>save(edit(t,{due:e.target.value||null}))}/></label>
          <label>After <select value={t.after??""} onChange={e=>save(edit(t,{after:e.target.value||null}))}>
            <option value="">None</option>{plan.entries.filter(x=>x.id!==t.id).map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
          {plan.personal&&!t.done&&(s.n<3?<p>Limited history ({s.n})</p>:<p>Based on {s.n} completions · {summary(edit(t,{minutes:s.minutes}))} <button onClick={()=>save(edit(t,{minutes:s.minutes}))}>Accept {s.minutes} min</button></p>)}
          <label className="block"><input type="checkbox" checked={t.done} onChange={()=>save(edit(t,{done:!t.done,completed:t.done?null:Date.now(),actual:null}))}/> Completed</label>
          {t.done&&plan.personal&&number("Actual minutes (optional)",t.actual,actual=>save(edit(t,{actual})),1)}
          <button onClick={()=>save({...plan,entries:plan.entries.filter(x=>x!==t)})}>Unlink</button>
        </details>
      })}
      <h3>Compare paid shifts</h3>
      {number("Net cents / hour",rate,R)}
      {number("A hours",a,A)}{number("B hours",b,B)}
      {[a,b].map((hours,i)=>hours!==null&&<div key={i}>{i?"B":"A"} · {summary(shift(plan,hours,rate))}
        <button onClick={()=>{save(shift(plan,hours,rate));A(null);B(null)}}>Apply {i?"B":"A"}</button></div>)}
      <button onClick={()=>{A(null);B(null);R(null)}}>Cancel comparison</button>
      <button disabled={!undo} onClick={()=>{if(undo)save(undo);setUndo(undefined)}}>Undo last change</button>
      <button onClick={()=>save({...plan,entries:plan.entries.map(t=>({...t,actual:null}))})}>Reset history</button>
      <a download="aven-plan.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(plan,null,2))}>Export shared plan</a>
      <button onClick={()=>save(emptyPlan)}>Clear shared plan</button>
    </div>
  </details>
}
