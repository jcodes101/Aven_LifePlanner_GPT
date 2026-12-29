"""One-shot assistant-token loss on official validation trees held back from fitting."""
from train import ROOT, BASE, MODES, AutoTokenizer, json, torch, PeftModel, load, encode, loss, digest

@torch.inference_mode()
def evaluate():
    target=ROOT/"evaluation.json"
    if target.exists():
        raise FileExistsError("Preserve existing evaluation")
    rows=[json.loads(line) for line in (ROOT/"pairs.jsonl").read_text().splitlines()]
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    model=load().eval()
    results={}
    for mode,name in MODES.items():
        src=ROOT/name
        meta=json.loads((src/"manifest.json").read_text())
        if meta["mode"]!=mode or digest(src/"adapter_model.safetensors")!=meta["sha"]:
            raise ValueError("Mismatched adapter")
        pairs=[]
        for r in rows:
            if r["split"]!="test" or r["mode"]!=mode:
                continue
            try:
                pairs.append(encode(tok,mode,r["messages"]))
            except AssertionError:
                continue
            if len(pairs)==20:
                break
        counts=[int((labels!=-100).sum()) for _,labels in pairs]
        def score(m):
            return sum(loss(m,p).item()*n for p,n in zip(pairs,counts))/sum(counts) if pairs else None
        base=score(model)
        net=PeftModel.from_pretrained(model,src).eval()
        adapted=score(net)
        results[mode]=dict(n=len(pairs),tokens=sum(counts),base=base,adapted=adapted,sha=meta["sha"])
        print(mode,results[mode],flush=True)
        model=net.unload().eval()
    target.write_text(json.dumps(results,indent=2))

if __name__=="__main__":
    evaluate()
