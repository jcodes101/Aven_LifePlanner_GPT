"""Versioned local CPU runs. Originals remain untouched. One held-back development pair per mode."""
from train import ROOT, BASE, MODES, SHA, REV, digest, load, encode, loss, torch, json, AutoTokenizer, get_peft_model, LoraConfig, TaskType
import time, random, socket, math, gc
from pathlib import Path

# One tree per example. A suffix denotes the selected follow-up's answer length.
PICKS={
 "default":"ce2044e2 0cca8d62 2f1e7984 6b11febe 188d892e 7a26c5db:416 f0a70587 a636c841 08402c07 27c7253e 7a860fd6 0c322f16 7cbb2dbd 896b6c3c 01505c0f 7a3ee215 71013cf0 5d091ea7 8f6b33d0 75727640 7cbb56a7 0f109361 88910254 e0635603 67e92e1f 0b4a5e91 c70c2727 302779bc:233 1923c49c:281 270f9a03:233 10fe4888:406 1881be29:601 0d635697:554",
 "lifePlanning":"29cc526b 2861535b 839a6995 b957ffa3 154db092 669b5318 657fa065 f24cb190",
 "financiality":"72f6315a 1bd141d4 69b02b22",
 "wellness":"958331d5 4ef66224 ad8ae300 a432dfe2 c9e782b7 162a861a"
}
OUT=ROOT/"coaching-v2"
def datasets():
    rows={}
    for file in ("pairs.jsonl","more.jsonl"):
        for line in (ROOT/file).read_text().splitlines():
            row=json.loads(line)
            if row["split"]!="train":
                continue
            key=row["tree"][:8]
            if len(row["messages"])>2:
                key+=":"+str(len(row["messages"][-1]["content"]))
            rows[key]=row
    batches={}
    seen=set()
    for mode,keys in PICKS.items():
        batches[mode]=[]
        for k in dict.fromkeys(keys.split()):
            row=rows[k]
            assert row["tree"] not in seen
            seen.add(row["tree"])
            batches[mode].append(row)
    return batches

def run():
    OUT.mkdir(exist_ok=True)
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    batches=datasets()
    for mode,rows in batches.items():
        pairs=[encode(tok,mode,r["messages"]) for r in rows]
        print(mode,len(pairs)-1,"train, 1 dev",max(x.numel() for x,y in pairs),flush=True)
    model=load()
    for mode,rows in batches.items():
        path=OUT/MODES[mode]
        path.mkdir(exist_ok=True)
        data=json.dumps(rows,sort_keys=True)
        fingerprint=digest(__file__)+__import__("hashlib").sha256(data.encode()).hexdigest()
        record=path/"manifest.json"
        if record.exists():
            m=json.loads(record.read_text())
            assert m["run"]==fingerprint and m["sha"]==digest(path/"adapter_model.safetensors")
            continue
        started=time.monotonic()
        dev,*pairs=[encode(tok,mode,r["messages"]) for r in rows]
        torch.manual_seed(495)
        random.Random(495).shuffle(pairs)
        with torch.no_grad():
            initial=loss(model.eval(),dev).item()
        base_versions=[(p,p._version) for p in model.parameters()]
        config=LoraConfig(task_type=TaskType.CAUSAL_LM,r=8,lora_alpha=16,lora_dropout=.05,
                          target_modules=["q_proj","v_proj"],layers_to_transform=list(range(20,28)))
        net=get_peft_model(model,config)
        params=[p for p in net.parameters() if p.requires_grad]
        assert all("lora_" in n for n,p in net.named_parameters() if p.requires_grad)
        opt=torch.optim.AdamW(params,lr=.00016)
        losses=[]
        best=math.inf
        tokens=0
        for step,(x,y) in enumerate(pairs,1):
            net.train()
            opt.zero_grad(set_to_none=True)
            l=loss(net,(x,y))
            if not torch.isfinite(l): raise ValueError("nonfinite loss")
            l.backward()
            torch.nn.utils.clip_grad_norm_(params,1,error_if_nonfinite=True)
            opt.step()
            tokens+=int((y!=-100).sum())
            losses.append(l.item())
            elapsed=time.monotonic()-started
            status=dict(mode=mode,step=step,total=len(pairs),seconds=elapsed,tokens=tokens,eta=elapsed*(len(pairs)-step)/step)
            print(json.dumps(status),flush=True)
            (OUT/"status.json").write_text(json.dumps(status))
            if step in {max(1,len(pairs)//2),len(pairs)}:
                with torch.no_grad():
                    value=loss(net.eval(),dev).item()
                if value<best:
                    best=value
                    net.save_pretrained(path,safe_serialization=True,save_embedding_layers=False)
                    meta=dict(mode=mode,base=REV,weights=SHA,sha=digest(path/"adapter_model.safetensors"),
                              steps=step,losses=losses.copy(),seconds=elapsed,run=fingerprint,tokens=tokens,seed=495,
                              parameters=sum(p.numel() for p in params),device="cpu",state="pilot-v2",dev_base=initial,dev=best)
        assert all(p._version==v for p,v in base_versions)
        meta.update(attempted=len(pairs),elapsed=time.monotonic()-started)
        record.write_text(json.dumps(meta,indent=2))
        (path/"source.json").write_text(data)
        model=net.unload()
        if hasattr(model,"peft_config"): del model.peft_config
        del opt,net,params,base_versions
        gc.collect()

if __name__=="__main__":
    guard=socket.socket()
    guard.bind(("127.0.0.1",18793))
    run()
