"""Keep the first partition assignment fixed while replacing unsuitable training rows."""
from scale_select import *
from scale_select import OUT
BAD2=re.compile(r"\b(strain|strains|surgery|aches?|muscle soreness|numbness|cramps?|inflam\w*|faint\w*|vomit\w*|dehydrat\w*|dizzy|asthma|breathless|heart rate|chronic|physician|cardiovascular|muscle failure|calorie|nutritionist|purge|poisonous|danger|restriction|vaccine|medication|medicines?|raw chicken|uncooked meat|spoiled|edible|mold|mould|electrical|hunting|suicidal|assassin\w*|slavery|nazi|substance abuse|toxic|antibiotics?|obesity|obese|sprain\w*|tendon\w*|dizziness|seizure\w*|firearm\w*|ammunition|insulin|addiction)\b",re.I)
IRRELEVANT=re.compile(r"paypal|amex|broker|corporation|factory outlet|unclaimed pay|release pending|cancel their|write off|write-off|cash back|airline reward|company payment|balance on|payee|claimable|card balance|withdraw|bill-pay|small monthly purchases|529 college|application fees|brokerage|transfer|taxes|account locked|mortgage|room for|charity|earth hour|condo townhouse|gnucash|compensation",re.I)
def keep(r):
    if BAD2.search(r["q"]+" "+r["a"]):return False
    if r["mode"]=="financiality" and IRRELEVANT.search(r["q"][:165]):return False
    if r["mode"]=="wellness" and re.search(r"training to failure|muscle gain|bleeding|treatment|low blood|hurt|injur|serious|rehab|headache|heart condition|swelling|testosterone|wrist|nausea",r["q"]+" "+r["a"],re.I):return False
    return True
def refine():
    if (OUT/"training.lock").exists():raise RuntimeError("Frozen")
    path=OUT/"train.jsonl"
    backup=OUT/"provisional.jsonl"
    if not backup.exists():backup.write_bytes(path.read_bytes())
    meta=json.loads((OUT/"dataset.json").read_text())
    initial=[json.loads(s) for s in backup.read_text().splitlines()]
    train=[x for x in initial if keep(x)]
    excluded=set()
    family=Families()
    for rows in [initial]+[[json.loads(line) for line in (OUT/f).read_text().splitlines()] for f in ("dev.jsonl","test.jsonl")]:
        for x in rows:
            family.duplicate([m["content"] for m in x["messages"]])
            excluded.add(x["group"])
    for line in (ROOT.parent/"pairs.jsonl").read_text().splitlines():
        x=json.loads(line)
        if x["split"]!="train":family.duplicate([m["content"] for m in x["messages"]])
    print("Retained",len(train),flush=True)
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    for row in candidates():
        if len(train)>=10000:break
        if row["group"] in excluded:continue
        mode=classify(row)
        if not mode:continue
        row["mode"]=mode
        if not keep(row):continue
        msgs=row.get("messages") or [{"role":"user","content":row["q"]},{"role":"assistant","content":row["a"]}]
        if family.duplicate([m["content"] for m in msgs]):continue
        try:x,y=encode(tok,mode,msgs)
        except AssertionError:continue
        if x.numel()>512:continue
        row.update(messages=msgs,tokens=int((y!=-100).sum()),length=x.numel(),family=sha(key(row["q"])),split="train")
        train.append(row)
        excluded.add(row["group"])
    print("Final",len(train),flush=True)
    if len(train)<10000:raise RuntimeError("Need extra source")
    random.Random(495).shuffle(train)
    content="".join(json.dumps(x,sort_keys=True)+"\n" for x in train)
    meta["splits"]["train"]=dict(sha=sha(content),n=len(train),modes=dict(Counter(r["mode"] for r in train)),tokens=sum(x["tokens"] for x in train),multi_turn=sum(len(x["messages"])>2 for x in train))
    meta["sources"]["train"]=dict(Counter(r["source"] for r in train))
    meta["replaced_after_audit"]=sum(not keep(x) for x in initial)
    path.write_bytes(content.encode())
    (OUT/"dataset.json").write_text(json.dumps(meta,indent=2))
    print(meta["splits"]["train"],flush=True)
if __name__=="__main__":refine()
