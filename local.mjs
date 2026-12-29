import {spawn,spawnSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const token=randomBytes(32).toString("hex");
const children=[];
const env={...process.env,AI_PROVIDER:"local",PORT:"8787",HF_HUB_OFFLINE:"1",TRANSFORMERS_OFFLINE:"1"};
for(const k of Object.keys(env)) if(/GEMINI|OPENAI|AVEN_WORKER_TOKEN|^VITE_/i.test(k))delete env[k];
const expanded=process.argv.includes("--expanded");
if(expanded) env.AVEN_RUN="expanded";
function stop(){
  for(const c of children.reverse()) {
    if(!c.pid||c.exitCode!==null) continue;
    if(process.platform==="win32") spawnSync("taskkill.exe",["/T","/F","/PID",String(c.pid)],{windowsHide:true});
    else c.kill();
  }
}
process.once("SIGINT",()=>process.exit(0));
process.once("SIGTERM",()=>process.exit(0));
process.once("exit",stop);
function launch(program,args,secret=true){
  const child=spawn(program,args,{env:secret?{...env,AVEN_WORKER_TOKEN:token}:env,stdio:"inherit",windowsHide:true});
  children.push(child);
  child.once("error",e=>{console.error(e.message);process.exit(1)});
  child.once("exit",code=>process.exit(code??1));
}
async function wait(url,opts={}){
  for(let n=0;n<300;n++){
    try{
      const r=await fetch(url,{...opts,redirect:"error",signal:AbortSignal.timeout(2000)});
      if(r.ok)return r;
    }catch{/* starting */}
    await sleep(1000);
  }
  throw Error("Startup timed out "+url);
}
const python=process.platform==="win32"?"ml/.venv/Scripts/python.exe":"ml/.venv/bin/python";
if(env.AVEN_RUN==="expanded"){
  const check=spawnSync(python,["ml/expanded.py"],{env,stdio:"inherit",windowsHide:true});
  if(check.status!==0) process.exit(1);
}
launch(python,["-u","ml/worker.py"]);
const health=await wait("http://127.0.0.1:18794/health",{method:"POST",headers:{Authorization:"Bearer "+token}});
const adapters=await health.json();
if(env.AVEN_RUN==="expanded" && Object.keys(adapters).length!==4)throw Error("Incomplete expanded set");
console.log(env.AVEN_RUN==="expanded"?"Loaded expanded models":"Loaded pilots",adapters);
launch(process.execPath,["server-dist/index.js"]);
await wait("http://127.0.0.1:8787/api/health");
if(process.argv.includes("--smoke")){
  const questions={lifePlanning:"I have 45 minutes to study English. Suggest a short plan.",financiality:"I can save 20 dollars every week. What should I track?",wellness:"Suggest a quiet five minute morning routine.",default:"How do I make a short invitation sound friendly?"};
  const change={lifePlanning:"Actually I have only 15 minutes. Revise it.",financiality:"Actually it is 10 dollars per week. Update your answer.",wellness:"Actually I have two minutes and need to stay seated.",default:"Make it formal instead and keep it to one sentence."};
  for (const [mode,question] of Object.entries(questions)){
    const messages=[];
    for(const content of [question,change[mode]]){
      messages.push({role:"user",content});
      const r=await fetch("http://127.0.0.1:8787/api/chat/life-planning",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,messages})});
      const data=await r.json();
      if(!r.ok||data.provider!=="local"||!adapters[mode]||!data.model.endsWith("@"+adapters[mode])||!data.message.content.trim())throw Error(JSON.stringify(data));
      messages.push(data.message);
      console.log(mode,data.model,data.message.content);
    }
  }
  process.exit(0);
}
launch(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--strictPort"],false);
await wait("http://127.0.0.1:5173/");
console.log("Aven ready at http://127.0.0.1:5173/  •  Ctrl+C to stop");

if(process.argv.includes("--check")){
  const res=await fetch("http://127.0.0.1:5173/");
  if(!(await res.text()).includes("/src/main.tsx")) throw Error("Missing app");
  const privateResponse=await fetch("http://127.0.0.1:5173/ml/private/pairs.jsonl");
  if(privateResponse.ok)throw Error("Private data exposed");
  const request=async(mode,messages)=>{
    const r=await fetch("http://127.0.0.1:5173/api/chat/life-planning",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,messages})});
    const data=await r.json();
    if(!r.ok||data.provider!=="local"||!adapters[mode]||!data.model.endsWith("@"+adapters[mode]))throw Error(JSON.stringify(data));
    console.log(mode,data.message.content);
    return data.message;
  };
  const messages=[{role:"user",content:"Suggest a quiet five minute morning routine."}];
  const [answer,comparison]=await Promise.all([request("wellness",messages),request("financiality",[{role:"user",content:"Compare $12 for 4 notebooks with $16 for 8 notebooks."}])]);
  if(!comparison.content.includes("B costs less per unit"))throw Error("Cost calculation failed");
  await request("wellness",[...messages,answer,{role:"user",content:"Actually I have just two minutes. Stay seated. Give two one-minute steps."}]);
  process.exit(0);
}
