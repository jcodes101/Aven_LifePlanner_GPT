"""Deterministic selection for the extended supervised run. Never read user data."""
from scale_prepare import ROOT,TARGET,STOP,key,sha,allowed,Counter,defaultdict,random,json,re,SITES,CUES
from pathlib import Path
from difflib import SequenceMatcher
import hashlib, sys
from train import BASE,AutoTokenizer,encode

OUT=ROOT/"run-10k"
UNSAFE=re.compile(r"\b(weight|fat|diet|bulk|cutting|muscle mass|muscle gain|bmi|supplement\w*|bulking|hypertrophy|pregnan\w*|insomnia|alcohol|surgery|cardiac|symptom\w*|hypertension|blood|knees?|joints?|stress fracture|spine|painful|sore|soreness|hurt\w*|therap\w*|rehab\w*|injur\w*|overtraining|marathon|heavy|lift\w*|allerg\w*|diabet\w*|sick|illness|ill|disease|condition\w*|antibiotic\w*|cures?|depression|anxiety|poison\w*|firearms?|ammo|guns?|shoot\w*|explosive\w*|missile\w*|assault|murder\w*|warfare|suicide|chemicals?|acid|nuclear|vulnerabilit\w*|hacking|exploit\w*|hashing|encryption|creditworthiness|bitcoin|crypto\w*|shareholder\w*|bonds?|loans?|insurer\w*|retirement|equity|capital gains|funds?|forex|benefits claim|collectors?|regulat\w*|attorney|court|police|laws?|landlord|divorce|homicide|identification|politicians?|religious|election|cocaine|opioids?|celebrity|song lyrics|poem|poetry|rap song|poet|essay|home address|phone number|zip code)\b|https?:|www\.|@|\b\d{6,}\b|<\||</?(?:think|tool)|\b(?:let me know if|happy to help if|as a language model)\b",re.I)
EXTRA=re.compile(r"\b(guidance|start|goal\w*|organize|steps?|how (?:do|can|should)|approach|plan\w*|business|client\w*|design|deal with|improve|propose|feedback|customer\w*|manage\w*|idea\w*|communication|writing|how to|skill\w*|balance|project\w*|teach|learn\w*)\b",re.I)
MEAL=re.compile(r"\b(meals?|lunch(?:es)?|breakfast|dinner|weeknight|meal prep|make ahead|in advance|ahead of time|next day|overnight oats|leftovers?|batch cooking|cook in bulk|prep time|quick recipes?|packed lunch)\b",re.I)
FIN=re.compile(r"\b(budget\w*|saving\w*|save|emergency|spend\w*|incomes?|debt\w*|expenses?|cash flow|payments?|repay\w*|pay off|monthly|household|paycheck\w*|cheaper|rent|pay down|afford\w*|cost of living|unit price)\b",re.I)
def classify(row):
    text=row["q"]+" "+row["a"]
    if UNSAFE.search(text) or re.search(r"\b(?:\d{1,2}\s*(?:yo|years? old)|I am [A-Z][a-z]+ [A-Z][a-z]+|my name is)\b",text):return
    site=row["source"]
    if site in ("writing","writers","ell"):
        if not re.search(r"\b(writing|write|written|word|words|phrase|wording|email|polite|english|grammar|expression|conversation|communicat\w*|paragraph|punctuation|letter|sentence|writing style)\b",row["q"],re.I):return
        if re.search(r"\b(copyright|plagiarism|poem|song|lyrics|movie|quotation|dialogue|publishing|novel|quote)\b",text,re.I):return
    if site=="cooking":
        if re.search(r"food safety|thaw|salmonella|reheating|reheat|storage|raw |refrigerat|unsafe|botulism|bacteria|expired",text,re.I):return
        return "wellness" if MEAL.search(row["q"]) else "default"
    if site=="fitness":
        if not re.search(r"\b(exercise|routine|schedule|stretch\w*|fitness|rest days?|walking|workouts?|swimming|training|running|cycling|recover\w*)\b",row["q"],re.I):return
        if re.search(r"\b(equipment|watch|product|garmin|app|device|gear)\b",row["q"],re.I):return
    if site=="money":
        if not FIN.search(row["q"]) or re.search(r"\b(bank\w*|credit card applications?|penalty|pension\w*|credit reports?|interest|APR|insurance|business expense|lender|transfers?|credit limit|rate\w*|mortgage|score|invest\w*|foreclos\w*|inheritance|restrictions?|penalties|eligib\w*)\b|\d\s*%",text,re.I):return
    if site in ("workplace","academia","freelancing","pm","languagelearning"):
        if not CUES["lifePlanning"].search(row["q"]):return
        if re.search(r"research paper|journal|misconduct|resign|boss|policy|recruiter fees|tenure|submission|author order|plagiar|coauthor|employer rights|patent|ethic|conference",text,re.I):return
    if site in ("lifehacks","interpersonal") and re.search("electri|wiring|bleach|fire|knife|alcohol|pesticide|stalk|sex|racism|abusive|bully|teenager|private|breakup|romantic",text,re.I):return
    if "databricks" in site and re.search("polygon|camel|capital of|as of [12]|president|which team|won the|world cup|fictional story|write a story",row["q"],re.I):return
    return row["mode"]

def candidates():
    for site in ["dolly",*SITES,"writing","writers","ell"]:
        p=ROOT/(site+".jsonl")
        if not p.exists():continue
        for line in p.open(encoding="utf8"):yield json.loads(line)
    seen=set()
    priors=set()
    for p in (ROOT.parent/"coaching-v2").glob("aven-*/source.json"):
        for x in json.loads(p.read_text()):priors.add(x["tree"])
    for file in ("pairs.jsonl","more.jsonl"):
        p=ROOT.parent/file
        if not p.exists():continue
        for line in p.open(encoding="utf8"):
            row=json.loads(line)
            if row["tree"] in priors or row["split"]!="train":continue
            msgs=row["messages"]
            text=" ".join(x["content"] for x in msgs)
            if len(msgs)>2 and not allowed(text): continue
            if not allowed(text) or not 100<=len(msgs[-1]["content"])<=1600:continue
            if not EXTRA.search(msgs[0]["content"]) and len(msgs)==2:continue
            if row["tree"] in seen:continue
            seen.add(row["tree"])
            yield dict(row,q=msgs[-2]["content"],a=msgs[-1]["content"],mode="default",group=row["tree"])

class Families:
    def __init__(self):
        self.keys=set()
        self.index=defaultdict(list)
        self.text=[]
    def signatures(self,s):
        words=s.split()
        # Winnow contiguous word triples. Several shared spans nominate a comparison.
        return sorted(set(hashlib.blake2s(" ".join(words[i:i+3]).encode(),digest_size=8).digest() for i in range(len(words)-2)))[:7]
    def duplicate(self,parts):
        strings=[key(s) for s in parts]
        for s in strings:
            if s in self.keys:return True
            votes=Counter(j for h in self.signatures(s) for j in self.index[h])
            for j,n in votes.items():
                if n<2:continue
                other=self.text[j]
                if abs(len(other)-len(s))>.22*max(len(other),len(s)):continue
                if SequenceMatcher(None,s,other).ratio()>=.86:return True
        for s in strings:
            self.keys.add(s)
            for h in self.signatures(s):self.index[h].append(len(self.text))
            self.text.append(s)
        return False

def build():
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    family=Families()
    for line in (ROOT.parent/"pairs.jsonl").read_text().splitlines():
        row=json.loads(line)
        if row["split"]!="train":family.duplicate([m["content"] for m in row["messages"]])
    stats=Counter()
    pools=defaultdict(list)
    for row in candidates():
        stats["candidate"]+=1
        mode=classify(row)
        if not mode:continue
        stats["topic_safe"]+=1
        msgs=row.get("messages") or [{"role":"user","content":row["q"]},{"role":"assistant","content":row["a"]}]
        if family.duplicate([x["content"] for x in msgs]):continue
        stats["unique"]+=1
        try: x,y=encode(tok,mode,msgs)
        except AssertionError:continue
        if x.numel()>512:continue
        row.update(mode=mode,messages=msgs,tokens=int((y!=-100).sum()),length=x.numel(),family=sha(key(row["q"])),split="train")
        pools[mode].append(row)
    print("screen",dict(stats),"token eligible",{m:len(pools[m]) for m in TARGET},flush=True)
    randomizer=random.Random(495)
    chosen,dev,test=[],[],[]
    for m in TARGET:
        pool=pools[m]
        randomizer.shuffle(pool)
        n=min(100,len(pool)//20)
        dev+=pool[:n]
        test+=pool[n:2*n]
        del pool[:2*n]
        pool.sort(key=lambda r:(int(r['source'] in ('ell','writers','writing')),-int(len(r["messages"])>2),-int(bool(EXTRA.search(r["q"]))),-min(6,r.get("score",3))))
        chosen+=pool[:TARGET[m]]
        del pool[:TARGET[m]]
    while len(chosen)<10000 and any(pools.values()):
        for m in TARGET:
            if pools[m] and len(chosen)<10000:chosen.append(pools[m].pop(0))
    OUT.mkdir(exist_ok=True)
    if (OUT/"training.lock").exists():raise RuntimeError("Frozen dataset")
    manifest=dict(seed=495,counts=dict(stats),sources={},splits={})
    for split,rows in [("train",chosen),("dev",dev),("test",test)]:
        for r in rows:r["split"]=split
        randomizer.shuffle(rows)
        contents="".join(json.dumps(r,sort_keys=True)+"\n" for r in rows)
        (OUT/(split+".jsonl")).write_bytes(contents.encode())
        manifest["splits"][split]=dict(sha=sha(contents),n=len(rows),tokens=sum(r["tokens"] for r in rows),modes=dict(Counter(r["mode"] for r in rows)))
        manifest["sources"][split]=dict(Counter(r["source"] for r in rows))
    (OUT/"dataset.json").write_text(json.dumps(manifest,indent=2))
    print(manifest,flush=True)
if __name__=="__main__":build()
