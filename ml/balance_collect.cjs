// Run after balance_sources.py. Never read user chats or load a model.
const {DIR,fs,path,input,files,select,mathmode}=require("./balance_filter.cjs")
const {worked}=require("./balance_math.cjs")
const crypto=require("node:crypto")
const assert=require("node:assert/strict")
const root=process.argv[2]||path.resolve(__dirname,"private")
const parent=path.join(root,"scale","run-10k")
const digest=b=>crypto.createHash("sha256").update(b).digest("hex")
const hashFile=f=>digest(fs.readFileSync(f))
const old=JSON.parse(fs.readFileSync(path.join(parent,"dataset.json")))
// Manual exclusions after candidate-topic audit. No test set existed at this point.
const reject=new Set()
for(const [site,ids] of Object.entries({
  money:[1160,5921],
  fitness:[313,2846,3105,3185,4131,4345,4530,6649,8237,9957,12521,14340,19692,23982,25328,27212,27252,34431,34569,36918,39715,40067,40566,41008],
  sports:[114,3062,5707,5859,9198,17899],
  bicycles:[3393,14722,24226,44060,55260,57683,61855,63690],
  outdoors:[5726,25763]
}))for(const id of ids)reject.add(site+"/"+id)
const stats={},topics={},candidates=[]
function inc(source,stage){
  const record=stats[source]??={}
  record[stage]=(record[stage]||0)+1
}
const key=s=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()
function shingles(s){
  const words=s.split(" "),pieces=new Set()
  for(let i=0;i<words.length-2;i++){
    let h=2166136261,word=words[i]+" "+words[i+1]+" "+words[i+2]
    for(let j=0;j<word.length;j++)h=Math.imul(h^word.charCodeAt(j),16777619)
    pieces.add(h>>>0)
  }
  return pieces
}
class Seen{
  constructor(){this.exact=new Set();this.text=[];this.index=new Map()}
  check(parts,register=false){
    const keep=[]
    for(let part of parts){
      const s=key(part)
      if(!s)continue
      const masked=s.replace(/\d+/g,"#")
      if(this.exact.has(masked)){
        if(register)continue
        return false
      }
      const sh=shingles(masked),sig=Array.from(sh).sort((a,b)=>a-b).slice(0,14)
      if(!register){
        const votes=new Map()
        for(const h of sig)for(const idx of this.index.get(h)??[])votes.set(idx,(votes.get(idx)||0)+1)
        for(const [idx,hits] of votes){
          const [prev,n]=this.text[idx]
          if(hits<2||Math.min(sh.size,n)<.72*Math.max(sh.size,n))continue
          let overlap=0
          for(const h of shingles(prev))if(sh.has(h))overlap++
          if(2*overlap>=.80*(sh.size+n))return false
        }
      }
      keep.push([masked,sh.size,sig])
    }
    for(const [masked,n,sig] of keep){
      this.exact.add(masked)
      for(const h of sig){
        if(!this.index.has(h))this.index.set(h,[])
        this.index.get(h).push(this.text.length)
      }
      this.text.push([masked,n])
    }
    return true
  }
}
const sample=new Seen()
assert(sample.check(["This offer costs $350 per month or $3500 for a full year."]))
assert(!sample.check(["This offer costs $400 per month or $3900 for a full year!"]))
assert(!sample.check(["This offer costs $350 per month or $3500 for a full year now."]))
const seen=new Seen(),groups=new Set()
for(const split of ["train","dev","test"]){
  const f=path.join(parent,split+".jsonl")
  assert.equal(hashFile(f),old.splits[split].sha)
  for(const r of files(f)){
    groups.add(r.group)
    seen.check([r.q,r.a,...r.messages.map(m=>m.content)],true)
  }
}
for(const prev of ["pairs.jsonl","more.jsonl"])for(const r of files(path.join(root,prev)))seen.check(r.messages.map(m=>m.content),true)
const SE="0bea7f6680d8ce12e1bfa6d8762d62ac3d44fd1c",GSM="3101c7d5072418e28b9008a6636bde82a006892c"
function admit(r,parts){
  const {source,topic,q,a,group}=r
  inc(source,"screened")
  if(groups.has(group)||!seen.check(parts))return
  assert(q!==a && key(q)!==key(a))
  groups.add(group)
  r.family=digest(key(q).replace(/\d+/g,"#"))
  r.mode=["budget","arithmetic"].includes(topic)?"financiality":"wellness"
  r.messages=[{role:"user",content:q},{role:"assistant",content:a}]
  r.review="automated-v1"
  candidates.push(r)
  inc(source,"deduplicated")
  topics[topic]=(topics[topic]??0)+1
}
for(const source of ["money","fitness","sports","bicycles","outdoors","cooking"]){
  for(const record of input(source+"-ranked")){
    const {t,q:body,tags,a,qmeta,ameta}=record
    inc(source,"linked")
    const group=source+"/"+qmeta[0]
    if(groups.has(group)||reject.has(group))continue
    const topic=select(source,record)
    if(!topic)continue
    const q=t+"\n"+body
    if(/\b(?:toffee|gambling|toxic|moldy|red beans|uncooked beans|shelf life|choke|choking|food safety|raw flour|nightshade|sick|undercooked|cyanide|salmonella|hangover|raw dough|human milk|rash|listeria|botulism|shampoo|poison|toxicity|toxins?|sore throat|allergens?|diagnosed|hypertension|high cholesterol|cold smoke|sous vide|expiry|poisoning|sickness|dehydration|deadly|parasites?|feeding a baby|injuries|wounds?|body image|raw chicken|pesticide|muscle soreness|bleach|oven cleaner|dish soap|methyl|ammonia|dry ice|stomach|hangover|nasal|breathless|drinking water safety|thawed|tree nuts allergy|recipes online)\b/i.test(q+" "+a))continue
    if(a.length+q.length>2620||key(t)===key(body))continue
    assert(qmeta[1]!==ameta[1]&&ameta[4]>0)
    const info=([id,user,date,license,score],type)=>({id,author:"https://"+source+".stackexchange.com/users/"+user,date,license,score,url:"https://"+source+".stackexchange.com/"+type+"/"+id})
    admit({source,group,topic,q,a,tags,revision:SE,question:info(qmeta,"q"),answer:info(ameta,"a"),score:ameta[4],changes:"Stripped markup, collapsed whitespace and joined title with body."},[q,t,body,a])
  }
  console.log(source,stats[source])
}
const source="openai/grade-school-math"
assert.equal(hashFile(path.join(DIR,"gsm-train.jsonl")),"17f347dc51477c50d4efb83959dbb7c56297aba886e5544ee2aaed3024813465")
assert.equal(hashFile(path.join(DIR,"gsm-LICENSE")),"86bbb73e855821d7c401912fd4bf82e34313e6e3b6fd6f909f2b6cc9e209a53b")
for(const [i,r] of input("gsm-train").entries()){
  inc(source,"train")
  const topic=mathmode(r)
  if(!topic)continue
  inc(source,"topic")
  let a
  try{a=worked(r.answer)}catch{continue}
  const q=r.question.trim()
  if(key(q).length<30||a.length<15)continue
  admit({source,group:"gsm8k/train/"+(i+1),topic,q,a,revision:GSM,license:"MIT",author:"OpenAI",line:i+1,changes:"Removed calculator annotations and repeated final answer marker."},[q,a])
}
console.log(stats[source],topics)
fs.writeFileSync(path.join(DIR,"pool.jsonl"),candidates.map(x=>JSON.stringify(x)+"\n").join(""))
fs.writeFileSync(path.join(DIR,"pool.json"),JSON.stringify({stats,topics,parent:hashFile(path.join(parent,"dataset.json")),pool:hashFile(path.join(DIR,"pool.jsonl"))},null,2))
