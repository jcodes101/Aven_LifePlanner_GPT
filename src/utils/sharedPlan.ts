export type Entry = {
  id: string
  title: string
  source: string
  kind: string
  minutes: number | null
  original: number | null
  due: string | null
  after: string | null
  cents: number | null
  done: boolean
  actual: number | null
  completed: number | null
}
export type Plan = {
  version: 1
  weekly: number | null
  weeks: number
  balance: number | null
  target: number | null
  entries: Entry[]
  personal: boolean
}
export const emptyPlan: Plan = {
  version: 1, weekly: null, weeks: 1, balance: null, target: null, entries: [], personal: false,
}

export function suggest(plan: Plan, task: Entry, at = Date.now()) {
  const ratios = plan.personal ? plan.entries
    .filter(t => t.id !== task.id && t.done && t.kind === task.kind &&
      t.completed && t.completed < at && t.actual && t.actual > 0 && t.original && t.original > 0)
    .sort((a,b) => b.completed! - a.completed!).slice(0,10)
    .map(t => Math.min(2,Math.max(.5,t.actual! / t.original!))).sort((a,b) => a-b) : []
  const n = ratios.length
  if (n < 3 || !task.original) return { n, minutes: task.original }
  const median = (ratios[Math.floor(n/2)] + ratios[Math.floor((n-1)/2)]) / 2
  return { n, minutes: Math.max(5,5*Math.round(task.original*(1+n/(n+3)*(median-1))/5)) }
}

export function evaluate(plan: Plan) {
  const problems = new Set<string>()
  const tasks = new Map(plan.entries.map(t => [t.id,t]))
  if (tasks.size !== plan.entries.length) throw new Error("Duplicate task")
  const pending = plan.entries.filter(t => !t.done)
  const left = plan.weekly === null || pending.some(t => t.minutes === null) ? null :
    plan.weekly*plan.weeks-pending.reduce((sum,t) => sum+t.minutes!,0)
  if (left !== null && left < 0) problems.add(`Short by ${-left} minutes across ${pending.map(t=>t.title).join(", ")}`)
  const visited = new Set<string>()
  function visit(t: Entry, path: Set<string>) {
    if (path.has(t.id)) return void problems.add("Prerequisite cycle involving "+t.title)
    if (visited.has(t.id) || t.done) return
    if (t.after) {
      const parent = tasks.get(t.after)
      if (!parent) problems.add("Missing prerequisite for "+t.title)
      else {
        if (!parent.done && parent.due && t.due && parent.due > t.due)
          problems.add(parent.title+" is due after "+t.title+" and must finish earlier")
        visit(parent,path.add(t.id))
      }
    }
    visited.add(t.id)
  }
  for (const t of pending) visit(t,new Set())
  let cash = plan.balance
  for (const t of [...pending].sort((a,b)=>(a.due??"9999").localeCompare(b.due??"9999"))) {
    cash = cash===null || t.cents===null ? null : cash+t.cents
    if (cash!==null && cash<0 && t.due) problems.add("Projected negative balance after "+t.title+" on "+t.due)
  }
  return {left,gap:cash===null||plan.target===null?null:Math.max(0,plan.target-cash), problems:[...problems]}
}

export function shift(plan: Plan, hours: number, rate: number|null): Plan {
  if (!Number.isInteger(hours)||hours<0||rate!==null&&(!Number.isSafeInteger(rate)||rate<0)) throw new Error("Invalid shift")
  let index = 0
  while (plan.entries.some(t=>t.id==="shift-"+index)) index++
  return {...plan, entries:[...plan.entries,{
    id:"shift-"+index,title:"Paid shift",kind:"work",source:"Comparison",minutes:hours*60,
    original:hours*60,cents:rate===null?null:hours*rate,due:null,after:null,done:false,actual:null,completed:null
  }]}
}
