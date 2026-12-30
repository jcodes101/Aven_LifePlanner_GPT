const assert=require("node:assert/strict")
function number(s) {
  if(!/^-?(?:\d{1,12}|\d{1,3}(?:,\d{3})+)?(?:\.\d{1,9})?$/.test(s) || !/\d/.test(s))throw Error("number")
  return Number(s.replaceAll(",",""))
}
function calc(text){
  if(text.length>120)throw Error("expression")
  const expr=text.toLowerCase().replace(/(?<=\d)\s*x\s*(?=[\d(])/g,"*").replace(/[×]/g,"*").replace(/÷/g,"/").replace(/[−–]/g,"-").replace(/\s+/g,"")
  const seq=expr.match(/[\d.,]+|[-+*/()%]/g)
  if(!seq||seq.join("")!==expr)throw Error("bad symbols")
  let k=0
  function primary(){
    const v=seq[k++]
    let z
    if(v==="("){z=add();if(seq[k++]!==")")throw Error("paren")}
    else if(v==="-")z=-primary()
    else z=number(v)
    if(seq[k]==="%"){k++;z/=100}
    return z
  }
  function term(){let z=primary();while(["*","/"].includes(seq[k])) z=seq[k++]==="*"?z*primary():z/primary();return z}
  function add(){let z=term();while(["+","-"].includes(seq[k])) z=seq[k++]==="+"?z+term():z-term();return z}
  const n=add()
  if(k!==seq.length||!Number.isFinite(n)||Math.abs(n)>1e10)throw Error("nonfinite or trailing")
  return n
}
function worked(text){
  const parts=text.split(/\s*####\s*/)
  if(parts.length!==2)throw Error("format")
  const target=number(parts[1].trim())
  const matches=Array.from(parts[0].matchAll(/<<([^<>]+?)=([^<>]+?)>>/g))

  let last
  for(const [whole,expr,v] of matches){
    last=number(v.trim())
    if(Math.abs(calc(expr)-last)>1e-6)throw Error("arithmetic")
  }
  if(last!==target){
    // Some human solutions have no calculator tags on the final line.
    const line=parts[0].trim().split("\n").at(-1).replaceAll("$","")
    const tail=line.match(/([0-9.,+×÷*/%−–()\s-]+)\s*=\s*(-?[\d,]+(?:\.\d+)?)(?![\d])/)
    if(!tail||!/[+\-*×÷/−–]/.test(tail[1])||number(tail[2])!==target||Math.abs(calc(tail[1].trim())-target)>1e-6)throw Error("final")
  }
  const a=parts[0].replace(/<<[^<>]+>>/g,"").trim()
  if(/[<>#]|(?:https?|www)\b|@/.test(a)||!a.includes(parts[1].trim())&&!a.replaceAll(",","").includes(String(target)))throw Error("visible")
  return a
}
if(require.main===module){
  assert.equal(calc("2 + 25% * (10-2)"),4)
  assert.equal(calc("4*5/2+7-1"),16)
  for(const x of ["eval(5)","1/0","1<<4","2**3","1.2.3","(8-3","1+2)"])assert.throws(()=>calc(x))
  assert.throws(()=>worked("4/2=<<4/2=1>>1\n#### 1"))
  assert.equal(worked("4/2=<<4/2=2>>2\n#### 2"),"4/2=2")
  const {input,mathmode}=require("./balance_filter.cjs")
  let counts={}
  for(let i of input("gsm-train")){
    const k=mathmode(i)
    if(!k)continue
    let v="valid"
    try{worked(i.answer)}catch(err){v=err.message}
    counts[k+' '+v]=(counts[k+' '+v]??0)+1
  }
  console.log(counts)
}
module.exports={worked}
