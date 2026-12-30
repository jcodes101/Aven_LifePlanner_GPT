import {emptyPlan, evaluate, shift, suggest, type Entry} from "../../src/utils/sharedPlan"

const task=(id:string,minutes:number):Entry=>({
  id,title:id,minutes,original:minutes,kind:"study",done:false,source:"fixture",
  completed:null,actual:null,cents:0,after:null,due:null
})
const plan={...emptyPlan,weekly:720,balance:0,target:8000,entries:[task("study",480),task("exercise",180)]}
test("both paid shifts use the same original ledger",()=>{
  expect(evaluate(shift(plan,5,1600))).toMatchObject({left:-240,gap:0})
  expect(evaluate(shift(plan,1,1600))).toMatchObject({left:0,gap:6400})
  expect(evaluate(shift(plan,1,null)).gap).toBeNull()
  expect(evaluate(plan)).toMatchObject({left:60,gap:8000})
})
test("three weeks of four hours cannot cover twenty",()=>{
  expect(evaluate({...emptyPlan,weekly:240,weeks:3,entries:[task("course",1200)]}).left).toBe(-480)
})
test("cycles and missing nodes",()=>{
  const a={...task("a",1),after:"b"}
  expect(evaluate({...plan,entries:[a]}).problems.join()).toMatch(/Missing/)
  expect(evaluate({...plan,entries:[a,{...task("b",1),after:"a"}]}).problems.join()).toMatch(/cycle/)
})
test("only prior comparable completions count and adjustments never compound",()=>{
  const entries=[1,2,3].map(i=>({...task(String(i),60),done:true,completed:i,actual:90,minutes:75}))
  const p={...plan,personal:true,entries}
  const next=task("next",60)
  expect(suggest(p,next,3)).toEqual({n:2,minutes:60})
  expect(suggest(p,next,4)).toEqual({n:3,minutes:75})
  expect(suggest({...p,personal:false},next)).toEqual({n:0,minutes:60})
})
