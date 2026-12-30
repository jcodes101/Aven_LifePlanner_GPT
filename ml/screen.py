"""Create a private candidate list from pinned OASST2. Only reviewed IDs go into fitting."""
from prepare import ROOT, eligible, key, json, re, pq, defaultdict, hashlib
REV="179dd21fc55192153d94adb0e0ce8f69e222bf75"
TRAIN="train-00000-of-00001-88ba0162028a73fc.parquet"
VALID="validation-00000-of-00001-1deeef95c3248fe0.parquet"
def generate():
    if (ROOT/"oasst2-rev.txt").read_text().strip()!=REV:
        raise ValueError("Unexpected OASST2 revision")
    prior=[json.loads(s) for s in (ROOT/"pairs.jsonl").read_text().splitlines()]
    reserved={r["tree"] for r in prior}
    seen={key(m["content"]) for r in prior for m in r["messages"]}
    for b in pq.ParquetFile(ROOT/("oasst2-"+VALID)).iter_batches(512):
        for r in b.to_pylist():
            reserved.add(r["message_tree_id"])
            seen.add(key(r["text"] or ""))
    by_id,children={},defaultdict(list)
    for b in pq.ParquetFile(ROOT/("oasst2-"+TRAIN)).iter_batches(512):
        for r in b.to_pylist():
            if r["message_tree_id"] in reserved or not eligible(r) or key(r["text"]) in seen:
                continue
            by_id[r["message_id"]]=r
            if r["role"]=="assistant":
                children[r["parent_id"]].append(r)
    for parent,items in children.items():
        choices=[x for x in items if x["rank"] is not None]
        if not choices and len(items)>1:
            continue
        a=min(choices,key=lambda x:x["rank"]) if choices else items[0]
        if not 110<len(a["text"])<2500:
            continue
        chain=[a]
        while chain[-1]["parent_id"] in by_id and len(chain)<4:
            chain.append(by_id[chain[-1]["parent_id"]])
        tree=a["message_tree_id"]
        if len(chain) not in (2,4) or chain[-1]["parent_id"] or any(
            x["message_tree_id"]!=tree or x["role"]!=("prompter" if i%2 else "assistant") for i,x in enumerate(chain)):
            continue
        chain.reverse()
        yield dict(tree=tree,source="OpenAssistant/oasst2",revision=REV,license="Apache-2.0",
                   ids=[x["message_id"] for x in chain],split="train",
                   messages=[dict(role="user" if x["role"]=="prompter" else "assistant",content=x["text"].strip()) for x in chain])
if __name__=="__main__":
    candidates=list(generate())
    print(len(candidates))
    (ROOT/"more.jsonl").write_text("".join(json.dumps(x)+"\n" for x in candidates))
