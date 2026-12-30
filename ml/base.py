import hashlib, json, os, shutil, struct
from pathlib import Path
ROOT = Path(__file__).resolve().parent / "private"
BASE = ROOT / "Qwen3-0.6B"
REV = "c1899de289a04d12100db370d81485cdf75e47ca"
SHA = "f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b"
URL = f"https://huggingface.co/Qwen/Qwen3-0.6B/resolve/{REV}/"
MODES = dict(lifePlanning="aven-life",financiality="aven-finance",wellness="aven-wellness",default="aven-general")
os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", USE_TF="0", HF_HOME=str(ROOT/"cache"))
import torch, requests, psutil
from transformers import AutoTokenizer, AutoConfig, AutoModelForCausalLM
torch.set_num_threads(4)

def fetch():
    BASE.mkdir(parents=True,exist_ok=True)
    files = ["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","LICENSE"]
    if shutil.disk_usage(BASE).free > 2_000_000_000:
        files.append("model.safetensors")
    for name in files:
        path = BASE/name
        if path.exists():
            continue
        with requests.get(URL+name,stream=True,timeout=90) as r:
            r.raise_for_status()
            tmp = path.with_suffix(".part")
            with tmp.open("wb") as f:
                for block in r.iter_content(1048576):
                    f.write(block)
            tmp.replace(path)

def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def load(stream=False):
    path = BASE/"model.safetensors"
    if path.exists():
        if digest(path)!=SHA:
            raise ValueError("Weight hash mismatch")
        return AutoModelForCausalLM.from_pretrained(BASE,local_files_only=True,use_safetensors=True,torch_dtype=torch.float32)
    if not stream or psutil.virtual_memory().available < 3_800_000_000:
        raise RuntimeError("Base unavailable. Free disk and run base.py or use --stream for online training with sufficient RAM.")
    # Low disk pilot. Fill the local architecture from BF16 in bounded chunks.
    model = AutoModelForCausalLM.from_config(AutoConfig.from_pretrained(BASE,local_files_only=True))
    state = model.state_dict()
    h = hashlib.sha256()
    with requests.get(URL+path.name,stream=True,timeout=120) as r, torch.no_grad():
        r.raise_for_status()
        def read(n):
            data = r.raw.read(n)
            if len(data)!=n:
                raise EOFError()
            h.update(data)
            return data
        size = struct.unpack("<Q",read(8))[0]
        if size>2**20:
            raise ValueError("Header")
        header=json.loads(read(size))
        header.pop("__metadata__",None)
        offset=0
        for k,v in sorted(header.items(),key=lambda i:i[1]["data_offsets"][0]):
            t=state[k].view(-1)
            end=offset+t.numel()*2
            if v["dtype"]!="BF16" or v["data_offsets"]!=[offset,end] or list(state[k].shape)!=v["shape"]:
                raise ValueError(k)
            for start in range(0,t.numel(),2**20):
                out=t[start:start+2**20]
                out.copy_(torch.frombuffer(bytearray(read(out.numel()*2)),dtype=torch.bfloat16))
            offset=end
        if h.hexdigest()!=SHA or set(state)-set(header)-{"lm_head.weight"}:
            raise ValueError("Invalid model")
    model.tie_weights()
    return model

def prompt(tokenizer,messages):
    return tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, enable_thinking=False)

if __name__=="__main__":
    fetch()
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    print(tok.decode(prompt(tok,[dict(role="user",content="Hello")])))
