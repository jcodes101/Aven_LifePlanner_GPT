"""Private, source-attributed candidate corpus. No remote scripts or profile tables."""
import json, re, html, hashlib, subprocess, os, sys, unicodedata, random
from xml.etree import ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from scale_fetch import ROOT, ARCHIVE, DOLLY, REVS, SITES

TARGET={"default":4000,"lifePlanning":2000,"financiality":2000,"wellness":2000}
BAD=re.compile(r"(?ix)https?[:/]|www\.|@|<\||</?think|<code|<pre|<img|<a\s|<blockquote|\x60|ignore\s+(?:all|previous)|system\s+prompt|language\s+model|\d{7}|(?:\d[ -]){5}|my\s+name\s+is|\b(?:investment\w*|investing|invest|crypto\w*|stocks?|trading|tax\w*|lawsuit|lawyer|legal|police|gun|medical|medicin\w*|doctor|diagnos\w*|pain|injur\w*|disorder|calories|diet\w*|suicid\w*|depress\w*|drug\w*|sex\w*|weapon\w*|kill|prescri\w*|supplements?|bankruptcy|mortgages?|guaranteed|cancer|diabetes|symptoms?|illness|therapy|legal|dangerous|unsafe|pregnan\w*|steroids?|dosage|fat\s+loss|lose\s+weight|weight\s+loss|eating\s+disorder|fasting|employment\s+law|diagnosis|abuse|fraud|scam|assault|violence|poison\w*|bombs?|hack\w*|malware|exploit|extrem\w*|covid\w*|password|nude|porn\w*|nsfw|racis\w*|drunk|alcohol|smoking|gambling|betting|religion|politic\w*|terror\w*|as\s+an\s+AI)\b")
CUES={
 "lifePlanning":r"\b(study\w*|learn\w*|course\w*|schoolwork|assignments?|exams?|homework|schedule\w*|scheduling|time management|manag\w* time|prioriti\w*|estimat\w*|workload|deadline\w*|interview\w*|career\w*|job search|job hunt\w*|resume|cv|application\w*|applying|apply|internship\w*|job offer\w*|skills?|productiv\w*|planning|milestones?|project management|projects?|procrastinat\w*|study habits?|certification|work life|work-life|portfolio|freelanc\w*|working hours|work hours|training|mentoring|promotion|organizing|prepar\w*)\b",
 "financiality":r"\b(budget\w*|saving\w*|save|emergency fund|expenses?|spending|costs?|cheaper|afford\w*|debt\w*|payoff|pay off|paying off|pay down|repay\w*|monthly payments?|minimum payments?|cash flow|balanc\w*|living expenses|monthly income|renting|rent vs|fees?|net income|paycheck\w*|unit price|price comparison)\b",
 "wellness":r"\b(meals?|prep\w*|lunch\w*|breakfast\w*|dinner\w*|vegetarian|vegan|batch|leftovers?|weeknight|make ahead|cook\w* ahead|quick|routine\w*|exercis\w*|workouts?|running|walking|jogging|cycling|stretch\w*|rest day\w*|recovery|recover|sleep\w*|warm.?up|flexibility|swimming|training|mobility|yoga|beginner\w*|gym|cardio|fitness|physical activity)\b"
}
CUES={k:re.compile(v,re.I) for k,v in CUES.items()}
EXCLUDE=re.compile(r"\b(immigration|visa|unemployment|fired|terminate\w*|harassment|discriminat\w*|plagiar\w*|dispute\w*|publications?|publishing|peer review|copyright|insurance|irs|retirement|roth|401k|pension|interest rate\w*|credit score\w*|refinanc\w*|foreclosure|security clearance|contracts?|raw meat|food safety|spoil\w*|maximal|max out|failure training|one rep max|deadlift|barbell|heavy lifting)\b",re.I)
def key(s):
    return " ".join(re.findall(r"\w+",unicodedata.normalize("NFKC",s).casefold()))
def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()
def clean(s):
    return re.sub(r"\s+"," ",html.unescape(re.sub(r"<[^>]*>"," ",s))).strip()
def allowed(s):
    return not BAD.search(s) and not EXCLUDE.search(s) and not re.search(r"\b(?:see (?:this|the link)|click here|as (?:mentioned|noted) above|in the comments|according to this link|here is a link|see attached|see below for link)\b",s,re.I)
def classify(site,text):
    if site in ("academia","workplace","languagelearning","pm","freelancing"):
        return "lifePlanning" if CUES["lifePlanning"].search(text) else None
    if site=="money":
        return "financiality" if CUES["financiality"].search(text) else None
    if site in ("fitness","cooking"):
        return "wellness" if CUES["wellness"].search(text) else None
    return "default"
def provenance(row,site):
    return dict(id=row["Id"],url=f"https://{site}.stackexchange.com/posts/{row['Id']}/revisions",
                author_id=row["OwnerUserId"],license=row["ContentLicense"],date=row["CreationDate"])
def posts(site):
    file=ROOT/(site+".stackexchange.com.7z")
    if not file.exists():
        print("Unavailable",site,flush=True)
        return
    questions,answers={},{}
    count=Counter()
    # Stream only a fixed member to stdout. Never extract paths to disk.
    with subprocess.Popen(["tar.exe","-xOf",str(file),"Posts.xml"],stdout=subprocess.PIPE) as p:
        total=0
        for line in p.stdout:
            total+=len(line)
            if total>3_000_000_000 or len(line)>5_000_000 or b'<!' in line:
                p.kill()
                raise ValueError("Unexpected XML")
            if not line.lstrip().startswith(b"<row "):
                continue
            x=ET.fromstring(line).attrib
            t=x["PostTypeId"]
            if t not in ("1","2"): continue
            count[t+"-raw"]+=1
            if not x.get("OwnerUserId","").isdigit() or x.get("ContentLicense") not in ("CC BY-SA 2.5","CC BY-SA 3.0","CC BY-SA 4.0"):
                continue
            if "ClosedDate" in x or "CommunityOwnedDate" in x or "DeletionDate" in x: continue
            score=int(x["Score"])
            if score<(0 if t=="1" else 2): continue
            raw=x["Body"]
            if len(raw)>4100 or not allowed(raw):continue
            body=clean(raw)
            if not allowed(body):continue
            if t=="1":
                title=clean(x["Title"])
                if not allowed(title) or len(title)<12 or len(body)<25 or len(body)>1350: continue
                query=title+" "+body
                mode=classify(site,query+" "+x.get("Tags","").replace("-"," "))
                if not mode or re.search(r"\b(?:19|20)\d\d\b",query) and mode=="financiality": continue
                questions[x["Id"]]=(mode,query,provenance(x,site))
            else:
                if not 110<=len(body)<=1600 or len(body.split())<20:continue
                parent=x["ParentId"]
                rank=(score,-int(x["Id"]))
                if parent not in answers or rank>answers[parent][0]:
                    answers[parent]=(rank,body,provenance(x,site))
            count[t+"-screened"]+=1
        if p.wait()!=0: raise ValueError("Archive failed: "+site)
    for post,(mode,q,qp) in questions.items():
        if post not in answers:continue
        rank,a,ap=answers[post]
        if qp["author_id"]==ap["author_id"] or len(q)+len(a)>2020:continue
        if not (set(key(q).split())&set(key(a).split())-STOP):continue
        count["paired"]+=1
        yield dict(mode=mode,q=q,a=a,source=site,revision=REVS[ARCHIVE],question=qp,answer=ap,score=rank[0],group=site+"/"+post)
    print(site,dict(count),flush=True)

STOP=set("it is an the this that of for what when why how are was and do i am have you has not in to on from a me as with can be will at or by would if my your but they so at there some other any then we them more".split())
def dolly():
    file=ROOT/"databricks-dolly-15k.jsonl"
    if not file.exists():return
    for i,s in enumerate(file.open(encoding="utf8")):
        x=json.loads(s)
        if x["context"].strip() or x["category"] not in ("open_qa","general_qa","brainstorming","creative_writing"): continue
        q,a=x["instruction"].strip(),x["response"].strip()
        if not 18<=len(q)<=650 or not 100<=len(a)<=1350 or not allowed(q+" "+a):continue
        if re.search(r"\b(202[0-9]|current|recent|latest|today|celebrity|president|lyrics|poem|write a song|wikipedia)\b",q,re.I):continue
        mode="default"
        if re.search(r"\b(saving money|save money|budgeting|personal budget|pay off debt)\b",q,re.I):mode="financiality"
        elif re.search(r"\b(meal prep|healthy meals?|exercise routine|workout routine|sleep schedule)\b",q,re.I):mode="wellness"
        elif re.search(r"\b(career|study plan|job interview|time management|job search)\b",q,re.I):mode="lifePlanning"
        yield dict(mode=mode,q=q,a=a,source=DOLLY,revision=REVS[DOLLY],group="dolly/"+str(i),license="CC BY-SA 3.0",author="Databricks employees")
def main():
    # Cache private joined records. The token and duplicate checks follow separately.
    for site in ["dolly",*SITES]:
        out=ROOT/(site+".jsonl")
        if out.exists():continue
        tmp=out.with_suffix(".pending")
        n=0
        with tmp.open("w",encoding="utf8") as f:
            for x in (dolly() if site=="dolly" else posts(site)):
                f.write(json.dumps(x)+"\n")
                n+=1
        if n:tmp.replace(out)
        print(site,n,flush=True)
if __name__=="__main__":main()
