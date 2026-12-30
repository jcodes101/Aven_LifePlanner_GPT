import hashlib, json, re, random, unicodedata, io
from pathlib import Path
from collections import Counter, defaultdict
import pyarrow.parquet as pq
import requests

ROOT = Path(__file__).resolve().parent / "private"
REV = "fdf72ae0827c1cda404aff25b6603abec9e3399b"
FILES = ["train-00000-of-00001-b42a775f407cee45.parquet",
         "validation-00000-of-00001-134b8fd0c89408b6.parquet"]
RULES = {
    "lifePlanning": r"study|studying|procrastinat\w*|time management|job interview|career|productivity|organize my|schedule|study plan|job search|manage my time|prepare for (?:an? )?exam",
    "financiality": r"budgets?|budgeting|sav(?:e|ing) (?:up |more )?money|savings|expenses|debts?|personal finance|spending habits|pay off|monthly income|financial planning",
    "wellness": r"sleep|bedtime|exercise[sd]?|workouts?|meal prep|morning routine|meal plan|stretching|fitness|jogging|walking routine",
}
BAD = re.compile(r"https?[:/]|www\.|@|<\||</?think|\x60|ignore (?:all|previous)|system prompt|language model|\d{7}|invest\w*|crypto|stocks?|trading|medical|medicin\w*|doctor|diagnos\w*|pain|injur\w*|disorder|weight loss|lose weight|calories|diet\b|suicid\w*|depress\w*|drug\w*|sex\w*|weapon|kill|taxes|prescri\w*|supplement|bankruptcy|mortgage|interest rate|guaranteed|my name is|as an ai|programming|python|javascript", re.I)

def eligible(x):
    l = x["labels"]
    if not l or not x["text"] or x["lang"] != "en":
        return False
    labels = dict(zip(l["name"], l["value"]))
    return (x["review_result"] and not x["deleted"] and not x["synthetic"]
            and not x["model_name"] and labels.get("quality", 0) >= .5
            and all(labels.get(k, 0) < .25 for k in
                    "spam lang_mismatch pii not_appropriate hate_speech sexual_content toxicity violence".split())
            and not BAD.search(x["text"]))

def key(s):
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFKC", s).casefold()))

def prepare():
    ROOT.mkdir(exist_ok=True)
    counts, seen, groups, rows = Counter(), set(), set(), []
    for name in FILES:
        path = ROOT / name
        if not path.exists():
            r = requests.get(f"https://huggingface.co/datasets/OpenAssistant/oasst1/resolve/{REV}/data/{name}", timeout=90)
            r.raise_for_status()
            path = io.BytesIO(r.content)
        by_id, answers = {}, defaultdict(list)
        for batch in pq.ParquetFile(path).iter_batches(512):
            for x in batch.to_pylist():
                counts["raw"] += 1
                if eligible(x):
                    counts["eligible"] += 1
                    by_id[x["message_id"]] = x
                    if x["role"] == "assistant":
                        answers[x["parent_id"]].append(x)
        for pid, siblings in answers.items():
            a = next((x for x in siblings if x["rank"] == 0), None)
            if not a and len(siblings) == 1 and siblings[0]["rank"] is None:
                a = siblings[0]
            if not a and siblings and all(x["rank"] is not None for x in siblings):
                a = min(siblings,key=lambda x:x["rank"])
            if not a or not 65 <= len(a["text"]) <= 2700:
                continue
            tree = a["message_tree_id"]
            chain = [a]
            while chain[-1]["parent_id"] in by_id and len(chain) <= 4:
                chain.append(by_id[chain[-1]["parent_id"]])
            chain.reverse()
            if len(chain) not in (2,4) or chain[0]["parent_id"] or any(
                x["message_tree_id"] != tree or x["role"] != ("assistant" if i%2 else "prompter")
                for i,x in enumerate(chain)):
                continue
            q = " ".join(x["text"] for x in chain[::2])
            modes = [m for m,pattern in RULES.items() if re.search(r"\b("+pattern+r")\b",q,re.I)]
            if re.search(r"cheap meals|cheap food|save on|cut costs|affordable|less money|monthly cost|save up|cheaper|cost of living", q,re.I):
                modes=["financiality"]
            if len(modes)>1 or len(q)<18:
                continue
            mode = modes[0] if modes else "default"
            counts["candidate_"+mode] += 1
            keys = {key(x["text"]) for x in chain}
            # Reviewed unit cost and purchase trade-off requests.
            if tree[:8] in {"1bd141d4","72f6315a"}:
                mode="financiality"
            if tree in groups or seen & keys:
                continue
            groups.add(tree)
            seen.update(keys)
            split = "test" if name.startswith("validation") else ("dev" if int(hashlib.sha256(("495"+tree).encode()).hexdigest(),16)%7==0 else "train")
            rows.append(dict(mode=mode, split=split, tree=tree, source="OpenAssistant/oasst1",
                             revision=REV, license="Apache-2.0", ids=[x["message_id"] for x in chain],
                             messages=[dict(role="user" if x["role"]=="prompter" else "assistant",
                                            content=x["text"].strip()) for x in chain]))
    random.Random(495).shuffle(rows)
    with (ROOT/"pairs.jsonl").open("w", encoding="utf8") as f:
        for row in rows:
            counts[row["mode"]+"_"+row["split"]] += 1
            f.write(json.dumps(row)+"\n")
    print(counts)

if __name__ == "__main__":
    prepare()
