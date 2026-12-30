"""Pin the parent, verify exact chat tokens offline and freeze independent specialist splits."""
import hashlib, json, random, os, sys, ast
from pathlib import Path
from collections import Counter

os.environ.update(USE_TORCH="0", USE_TF="0", HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",TOKENIZERS_PARALLELISM="false")
from transformers import AutoTokenizer

HERE=Path(__file__).resolve().parent
ROOT=Path(sys.argv[1]) if len(sys.argv)>1 else HERE/"private"
DIR=HERE/"private"/"scale"/"balance"
OUT=DIR.parent/"specialists-v1"
PARENT=ROOT/"scale"/"run-10k"
MODES=["financiality","wellness"]
def sha(path):
    with path.open("rb") as fp:
        return hashlib.file_digest(fp,"sha256").hexdigest()

def systems():
    tree=ast.parse((ROOT.parent/"train.py").read_text(encoding="utf8"))
    node=next(s.value for s in tree.body if isinstance(s,ast.Assign) and getattr(s.targets[0],"id",None)=="SYSTEM")
    return {i.arg:ast.literal_eval(i.value) for i in node.keywords}

def main():
    if OUT.exists() and any(OUT.iterdir()):raise RuntimeError("Cannot replace a frozen split")
    info=json.loads((DIR/"pool.json").read_text())
    assert info["pool"]==sha(DIR/"pool.jsonl")
    assert info["parent"]==sha(PARENT/"dataset.json")
    parent_run=(PARENT/"training.lock").read_text()
    assert parent_run==info["parent"]+sha(ROOT.parent/"scale_train.py")+sha(ROOT.parent/"train.py")
    tok=AutoTokenizer.from_pretrained(ROOT/"Qwen3-0.6B",local_files_only=True,trust_remote_code=False)
    assert tok.eos_token=="<|im_end|>"
    system=systems()
    specials=set(tok.all_special_ids)
    stats=Counter()
    eligible={m:[] for m in MODES}
    groups=set()
    families=set()
    with (DIR/"pool.jsonl").open(encoding="utf8") as f:
        for line in f:
            row=json.loads(line)
            m=row["mode"]
            assert row["group"] not in groups and row["family"] not in families
            groups.add(row["group"])
            families.add(row["family"])
            dialog=row["messages"]
            assert dialog==[dict(role="user",content=row["q"]),dict(role="assistant",content=row["a"])]
            prompt=tok.apply_chat_template([dict(role="system",content=system[m])]+dialog[:-1],tokenize=True,add_generation_prompt=True,enable_thinking=False)
            target=tok.encode(row["a"],add_special_tokens=False)
            n=len(prompt)+len(target)+1
            if n>768 or len(target)<5 or specials.intersection(target) or tok.decode(target)!=row["a"] or specials.intersection(tok.encode(row["q"],add_special_tokens=False)):
                stats[m+" rejected"]+=1
                continue
            row.update(tokens=len(target)+1,length=n)
            eligible[m].append(row)
            stats[m+" eligible"]+=1
    print(dict(stats),flush=True)
    rng=random.Random(495)
    partitions={"train":[],"dev":[],"test":[]}
    for m in MODES:
        pool=eligible[m]
        rng.shuffle(pool)
        hold=min(32,(len(pool)-2000)//2)
        if hold<8:raise ValueError("Insufficient distinct examples for "+m)
        partitions["dev"].extend(pool[:hold])
        partitions["test"].extend(pool[hold:hold*2])
        train=pool[hold*2:]
        # Prefer human forum answers on ties. Keep every eligible movement example.
        train.sort(key=lambda r:(r["topic"]=="arithmetic",r["topic"]=="meals",-min(5,r.get("score",1)),r["length"]>512))
        partitions["train"].extend(train[:2000])
    OUT.mkdir(exist_ok=True)
    manifest=dict(seed=495,screened=info,parent=parent_run,tokenizer=sha(ROOT/"Qwen3-0.6B"/"tokenizer.json"),
                  archive_hashes=json.loads((DIR/"archives.json").read_text()),
                  gsm_license=sha(DIR/"gsm-LICENSE"),gsm_train=sha(DIR/"gsm-train.jsonl"),splits={},token_checks=dict(stats),
                  selection={f.name:sha(f) for f in HERE.glob("balance_*.*") if f.suffix in (".py",".cjs") and "queue" not in f.name and "train" not in f.name})
    (OUT/"GSM8K-LICENSE").write_bytes((DIR/"gsm-LICENSE").read_bytes())
    for split,rows in partitions.items():
        rng.shuffle(rows)
        dest=OUT/(split+".jsonl")
        with dest.open("wb") as fp:
            for r in rows:
                r["split"]=split
                fp.write((json.dumps(r,sort_keys=True)+"\n").encode())
        summary=dict(n=len(rows),sha=sha(dest),tokens=sum(r["tokens"] for r in rows),longest=max(r["length"] for r in rows))
        for k in ["mode","topic","source"]:
            summary[k+"s"]=dict(Counter(r[k] for r in rows))
        manifest["splits"][split]=summary
        print(split,summary,flush=True)
    (OUT/"dataset.json").write_text(json.dumps(manifest,sort_keys=True,indent=2))
if __name__=="__main__":main()
