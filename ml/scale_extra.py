from scale_fetch import ROOT,ARCHIVE,fetch,REVS
from scale_prepare import posts
import json,requests
def supplement():
    info=requests.get(f"https://huggingface.co/api/datasets/{ARCHIVE}/revision/{REVS[ARCHIVE]}?blobs=true",timeout=60).json()
    files={x["rfilename"]:x["size"] for x in info["siblings"]}
    for site in ["writing","writers","ell"]:
        name=site+".stackexchange.com.7z"
        if name not in files or files[name]>200_000_000: continue
        dest=ROOT/(site+".jsonl")
        if dest.exists():continue
        fetch(ARCHIVE,[name])
        if not (ROOT/name).exists():continue
        tmp=dest.with_suffix(".working")
        with tmp.open("w",encoding="utf8") as f:
            for n,x in enumerate(posts(site)):
                f.write(json.dumps(x)+"\n")
        tmp.replace(dest)
        print(site,dest.stat().st_size,flush=True)
if __name__=="__main__":supplement()
