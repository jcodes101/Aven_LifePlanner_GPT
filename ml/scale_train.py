"""Bounded, interleaved CPU LoRA training. Run from project root with the project Python."""
import time, socket, os, json, gc, math, sys, shutil
from pathlib import Path
from train import BASE, ROOT, REV, SHA, MODES, SYSTEM, load, digest, torch, AutoTokenizer, encode, loss, LoraConfig, TaskType, get_peft_model
from peft import get_peft_model_state_dict, set_peft_model_state_dict
from safetensors.torch import load_file
from collections import Counter
import torch.nn.functional as F

OUT=ROOT/"scale"/"run-10k"
BATCH=4
BLOCK=64
SEED=495
LAYERS=list(range(22,28))
LR=0.00012

def write(path,obj):
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(obj,indent=2))
    temp.replace(path)

def read_data(split,manifest):
    path=OUT/(split+".jsonl")
    if digest(path)!=manifest["splits"][split]["sha"]:raise RuntimeError("Dataset changed")
    rows=[json.loads(line) for line in path.read_text().splitlines()]
    assert len(rows)==manifest["splits"][split]["n"]
    assert len({r["family"] for r in rows})==len(rows)
    return rows

def measured_loss(net,pair):
    # Batch size one, no padding. Project only hidden states that predict target tokens.
    x,y=pair
    start=int((y[0]!=-100).nonzero()[0].item())
    assert 0<start<x.size(1) and torch.equal(y[:,start:],x[:,start:])
    logits=net(input_ids=x,use_cache=False,logits_to_keep=x.size(1)-start+1).logits
    return F.cross_entropy(logits[0,:-1].float(),y[0,start:])

@torch.no_grad()
def evaluate(net,pairs):
    net.eval()
    count=sum(int((y!=-100).sum()) for _,y in pairs)
    return sum(measured_loss(net,(x,y)).item()*int((y!=-100).sum()) for x,y in pairs)/count

def adapter_path(mode):
    return OUT/MODES[mode]

def save_adapter(net,mode,path):
    path.mkdir(exist_ok=True,parents=True)
    net.save_pretrained(path,selected_adapters=[mode],safe_serialization=True,save_embedding_layers=False)
    return path if mode=="default" else path/mode

def fit():
    guard=socket.socket()
    guard.bind(("127.0.0.1",18793))
    manifest=json.loads((OUT/"dataset.json").read_text())
    rows=read_data("train",manifest)
    dev=read_data("dev",manifest)
    if len(rows)!=10000: raise RuntimeError("Need exactly 10,000 training pairs")
    if {r["family"] for r in rows}&{r["family"] for r in dev}:raise ValueError("Split collision")
    run=digest(OUT/"dataset.json")+digest(__file__)+digest(Path(__file__).with_name("train.py"))
    lock=OUT/"training.lock"
    if lock.exists() and lock.read_text()!=run:raise RuntimeError("Checkpoint mismatch")
    lock.write_text(run)
    torch.manual_seed(SEED)
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    base=load()
    versions=[(p,p._version) for p in base.parameters()]
    config=LoraConfig(task_type=TaskType.CAUSAL_LM,r=8,lora_alpha=16,lora_dropout=.05,
                      target_modules=["q_proj","v_proj"],layers_to_transform=LAYERS)
    modes=["lifePlanning","financiality","wellness","default"]
    batches={m:[r for r in rows if r["mode"]==m] for m in modes}
    checks={m:[encode(tok,m,r["messages"]) for r in dev if r["mode"]==m][:6] for m in modes}
    if not all(checks.values()) or not all(batches.values()):raise ValueError("Missing mode")
    opts,states,params={},{},{}
    for i,m in enumerate(modes):
        if i==0:net=get_peft_model(base,config,adapter_name=m)
        else:net.add_adapter(m,config)
        net.set_adapter(m)
        params[m]=[p for p in net.parameters() if p.requires_grad]
        assert params[m] and all("lora_" in n and "."+m+"." in n for n,p in net.named_parameters() if p.requires_grad)
        opts[m]=torch.optim.AdamW(params[m],lr=LR)
        path=adapter_path(m)
        path.mkdir(exist_ok=True)
        record=path/"progress.json"
        if record.exists():
            s=json.loads(record.read_text())
            assert s["run"]==run
            checkpoint=path/s["checkpoint"]
            weights=checkpoint/"adapter_model.safetensors"
            assert digest(weights)==s["sha"] and digest(checkpoint/"optimizer.pt")==s["optimizer"]
            set_peft_model_state_dict(net,load_file(str(weights)),adapter_name=m)
            opts[m].load_state_dict(torch.load(checkpoint/"optimizer.pt",map_location="cpu",weights_only=True))
        else:
            with torch.no_grad():
                net.eval()
                first=checks[m][0]
                torch.testing.assert_close(measured_loss(net,first),loss(net,first),atol=.0001,rtol=.0001)
            s=dict(mode=m,run=run,base=REV,weights=SHA,seed=SEED,device="cpu",layers=LAYERS,
                   parameters=sum(p.numel() for p in params[m]),seen=0,tokens=0,steps=0,elapsed=0,
                   total=len(batches[m]),dev_base=evaluate(net,checks[m]),dev_n=len(checks[m]),history=[])
        states[m]=s
        print(m,s["seen"],s["total"],"base development loss",s["dev_base"],flush=True)
    def status(current):
        total=sum(s["seen"] for s in states.values())
        seconds=sum(s["elapsed"] for s in states.values())
        value=dict(run=run,mode=current,completed=total,total=10000,elapsed=seconds,
                   eta_seconds=(10000-total)*seconds/max(1,total),tokens=sum(s["tokens"] for s in states.values()),
                   modes={m:[s["seen"],s["total"]] for m,s in states.items()})
        write(OUT/"status.json",value)
        print(json.dumps(value),flush=True)
    status("starting")
    while any(s["seen"]<s["total"] for s in states.values()):
        for m in modes:
            if (OUT/"pause").exists():return
            s=states[m]
            if s["seen"]==s["total"]:continue
            path=adapter_path(m)
            net.set_adapter(m)
            net.train()
            opt=opts[m]
            group=batches[m][s["seen"]:s["seen"]+(16 if s["seen"]==0 else BLOCK)]
            start=time.monotonic()
            for i in range(0,len(group),BATCH):
                mini=group[i:i+BATCH]
                torch.manual_seed(SEED+s["steps"]*11+modes.index(m))
                opt.zero_grad(set_to_none=True)
                rate=LR*min(1,(s["steps"]+1)/min(10,max(1,math.ceil(s["total"]/BATCH/10))))*(1-.8*s["seen"]/s["total"])
                for pg in opt.param_groups:pg["lr"]=rate
                for row in mini:
                    x,y=encode(tok,m,row["messages"])
                    l=measured_loss(net,(x,y))/len(mini)
                    if not torch.isfinite(l):raise ValueError("nonfinite loss")
                    l.backward()
                torch.nn.utils.clip_grad_norm_(params[m],1,error_if_nonfinite=True)
                opt.step()
                s["steps"]+=1
                s["seen"]+=len(mini)
                s["tokens"]+=sum(r["tokens"] for r in mini)
                if s["steps"]%4==0:print(m,s["seen"],"of",s["total"],flush=True)
            assert all(p._version==v for p,v in versions)
            slot="b" if s.get("checkpoint","").startswith("a") else "a"
            dest=save_adapter(net,m,path/slot)
            torch.save(opt.state_dict(),dest/"optimizer.pt")
            s.update(checkpoint=dest.relative_to(path).as_posix(),sha=digest(dest/"adapter_model.safetensors"),optimizer=digest(dest/"optimizer.pt"))
            if s["seen"]<=16 or s["seen"]==s["total"] or (s["seen"]-16)%256==0:
                score=evaluate(net,checks[m])
                s["history"].append([s["seen"],score])
                if score<s.get("best_loss",math.inf):
                    best=save_adapter(net,m,path/"best")
                    s.update(best_loss=score,best_at=s["seen"],best_sha=digest(best/"adapter_model.safetensors"))
            s["elapsed"]+=time.monotonic()-start
            write(path/"progress.json",s)
            status(m)
    status("finished")

if __name__=="__main__":fit()
