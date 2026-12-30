from pathlib import Path
import hashlib, requests
REV="70d244cc86ccca08cf5af4e1e306ecf908b1ad5e"
DIR=Path(__file__).resolve().parent/"private"/"Qwen3-1.7B"
FILES={"model-00001-of-00002.safetensors":"169ad53ec313c3a34b06c0809216e4fc072cce444a5d4ff2b59690d064130ed5",
       "model-00002-of-00002.safetensors":"912becff8d60672aa8628ef08c05898d9adf17c2ad4ae3caf99b065622fdeff9",
       "tokenizer.json":"aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4"}
if __name__=="__main__":
    DIR.mkdir(exist_ok=True)
    for name in ["config.json","tokenizer_config.json","generation_config.json","LICENSE","model.safetensors.index.json",*FILES]:
        dest=DIR/name
        if dest.exists():
            continue
        url=f"https://huggingface.co/Qwen/Qwen3-1.7B/resolve/{REV}/{name}"
        tmp=dest.with_suffix(".partial")
        h=hashlib.sha256()
        with requests.get(url,stream=True,timeout=120) as r,tmp.open("wb") as f:
            r.raise_for_status()
            for chunk in r.iter_content(2**20):
                f.write(chunk)
                h.update(chunk)
        if name in FILES and h.hexdigest()!=FILES[name]:
            raise ValueError(name)
        tmp.replace(dest)
        print(name,h.hexdigest(),flush=True)
