"""Version-pinned public human Q&A for the supplemental specialist splits."""
import hashlib, html, json, pathlib, re, subprocess, sys, os
from xml.etree import ElementTree as ET
from collections import Counter
from scale_fetch import REVS,ARCHIVE,ROOT,fetch
OUT=ROOT/"balance"
OUT.mkdir(parents=True,exist_ok=True)
SITES="money fitness cooking bicycles outdoors sports".split()
def sha(p):
    with p.open('rb') as fp:
        return hashlib.file_digest(fp,"sha256").hexdigest()
def get(url):
    import requests
    from requests.adapters import HTTPAdapter
    with requests.Session() as session:
        session.mount("https://",HTTPAdapter(max_retries=2))
        r=session.get(url,timeout=60)
        r.raise_for_status()
        return r.content

def gsm():
    rev="3101c7d5072418e28b9008a6636bde82a006892c"
    expected={"LICENSE":"86bbb73e855821d7c401912fd4bf82e34313e6e3b6fd6f909f2b6cc9e209a53b","train.jsonl":"17f347dc51477c50d4efb83959dbb7c56297aba886e5544ee2aaed3024813465"}
    (OUT/"gsm-revision.txt").write_text(rev)
    for name in ["LICENSE","grade_school_math/data/train.jsonl"]:
        b=get(f"https://raw.githubusercontent.com/openai/grade-school-math/{rev}/{name}")
        if hashlib.sha256(b).hexdigest()!=expected[name.split("/")[-1]]:raise ValueError("GSM8K hash")
        if name=="LICENSE":
            assert b"MIT License" in b
        else:
            assert len(b.splitlines())==7473
        (OUT/("gsm-"+name.split("/")[-1])).write_bytes(b)
        print("gsm",rev,name,hashlib.sha256(b).hexdigest(),flush=True)

def untag(s):
    return re.sub(r"\s+"," ",html.unescape(re.sub(r"<[^>]+>"," ",s))).strip()
def attribution(r):
    return [int(r["Id"]),int(r["OwnerUserId"]),r["CreationDate"],r["ContentLicense"],int(r["Score"])]
def extract(site,digest):
    path=ROOT/f"{site}.stackexchange.com.7z"
    if not path.exists():fetch(ARCHIVE,[path.name])
    if not path.exists() or sha(path)!=digest:raise ValueError("archive hash")
    listing=subprocess.check_output(["tar.exe","-tf",str(path)],timeout=120).decode().splitlines()
    if any(".." in i or ":" in i or "\\" in i or "/" in i for i in listing):raise ValueError("Unsafe archive")
    if listing.count("Posts.xml")!=1: raise ValueError("Posts.xml not unique")
    dest=OUT/(site+"-ranked.jsonl")
    q,a={},{}
    cnt=Counter()
    size=0
    with subprocess.Popen(["tar.exe","-xOf",str(path),"Posts.xml"],stdout=subprocess.PIPE) as p:
        for line in p.stdout:
            size+=len(line)
            if size>3_000_000_000 or len(line)>2_000_000 or b"<! " in line or b"<!" in line.upper():
                p.kill()
                raise ValueError("Unsafe XML")
            if not line.lstrip().startswith(b"<row "):continue
            r=ET.fromstring(line).attrib
            kind=r.get("PostTypeId")
            if kind not in ("1","2"):continue
            cnt[kind]+=1
            if "ClosedDate" in r or "CommunityOwnedDate" in r or "DeletionDate" in r:continue
            if not r.get("OwnerUserId","").isdigit() or r.get("ContentLicense") not in ("CC BY-SA 2.5","CC BY-SA 3.0","CC BY-SA 4.0"):continue
            score=int(r["Score"])
            if score< (0 if kind=="1" else 1):continue
            b=r["Body"]
            if len(b)>5500 or re.search(r"<(?:code|pre|img|blockquote)\b|@|<\||&#x60;",b,re.I):continue
            text=untag(b)
            if re.search(r"https?:|www\.|click here|this (?:site|link|video|article|page|chart)|see (?:the )?(?:link|figure|image)|\d{7}|my name is|<\||</?think|system prompt|ignore (?:all|previous)|language model|[{}]",text,re.I):continue
            if kind=="1":
                if not 18<=len(text)<=1850:continue
                title=untag(r["Title"])
                if len(title)<12 or "@" in title:continue
                q[r["Id"]]=(title,text,r.get("Tags",""),attribution(r))
            else:
                if not 72<=len(text)<=2200:continue
                parent=r["ParentId"]
                rank=(score,-int(r["Id"]))
                a.setdefault(parent,[]).append((rank,text,attribution(r)))
        if p.wait()!=0:raise ValueError("Archive read error")
    tmp=dest.with_suffix(".pending")
    with tmp.open("w",encoding="utf8") as fp:
        for pid,(title,body,tags,meta) in q.items():
            if pid not in a:continue
            for _,answer,source in sorted(a[pid],reverse=True):
                if meta[1]==source[1]:continue
                fp.write(json.dumps(dict(t=title,q=body,tags=tags,a=answer,qmeta=meta,ameta=source))+"\n")
                cnt["joined"]+=1
    tmp.replace(dest)
    print(site,dict(cnt),flush=True)
if __name__=="__main__":
    if "--cached" in sys.argv:
        meta=json.loads((OUT/"archives.json").read_text())
    else:
        gsm()
        url=f"https://huggingface.co/api/datasets/{ARCHIVE}/revision/{REVS[ARCHIVE]}?blobs=true"
        info=json.loads(get(url))
        assert info["sha"]==REVS[ARCHIVE]
        meta={x["rfilename"].split(".")[0]:x["lfs"]["sha256"] for x in info["siblings"] if x["rfilename"] in [s+".stackexchange.com.7z" for s in SITES]}
        (OUT/"archives.json").write_text(json.dumps(meta,indent=2))
    for site in SITES:
        if site not in meta:continue
        try:extract(site,meta[site])
        except Exception as e:print(site,type(e).__name__,str(e)[:120],flush=True)
