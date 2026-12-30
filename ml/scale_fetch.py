"""Fetch only versioned public data, never extract profiles or run remote code."""
import json, requests, hashlib, shutil, subprocess, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent/"private"/"scale"
ROOT.mkdir(exist_ok=True,parents=True)
ARCHIVE="flax-sentence-embeddings/stackexchange_xml"
DOLLY="databricks/databricks-dolly-15k"
REVS={ARCHIVE:"0bea7f6680d8ce12e1bfa6d8762d62ac3d44fd1c",DOLLY:"bdd27f4d94b9c1f951818a7da7fd7aeea5dbff1a"}
SITES="fitness cooking pm languagelearning money workplace academia freelancing lifehacks interpersonal".split()

def fetch(repo,names):
    rev=REVS[repo]
    r=requests.get(f"https://huggingface.co/api/datasets/{repo}/revision/{rev}?blobs=true",timeout=45)
    r.raise_for_status()
    info=r.json()
    assert info["sha"]==rev
    files={f["rfilename"]:f for f in info["siblings"]}
    for name in names:
        f=files[name]
        dest=ROOT/name
        if dest.exists():
            continue
        try:
            assert f["size"]<200_000_000
            r=requests.get(f"https://huggingface.co/datasets/{repo}/resolve/{rev}/{name}",timeout=120)
            r.raise_for_status()
            blob=r.content
            sha=hashlib.sha256(blob).hexdigest()
            assert len(blob)==f["size"] and sha==f["lfs"]["sha256"]
            tmp=dest.with_suffix(".part")
            tmp.write_bytes(blob)
            tmp.replace(dest)
            print(name,sha,flush=True)
            if name.endswith(".7z"):
                listing=subprocess.check_output(["tar.exe","-tf",str(dest)],timeout=120).decode().splitlines()
                assert listing.count("Posts.xml")==1
                print("Posts.xml found",flush=True)
        except Exception as exc:
            print(name,type(exc).__name__,flush=True)
if __name__=="__main__":
    fetch(DOLLY,["databricks-dolly-15k.jsonl"])
    fetch(ARCHIVE,[site+".stackexchange.com.7z" for site in SITES])
