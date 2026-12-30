"""Wait without PyTorch, then continue the two completed LoRAs in a separate directory."""
from pathlib import Path
import hashlib
import json
import os
import socket
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE / "private" / "scale"
PARENT = ROOT / "run-10k"
OUT = ROOT / "specialists-v1"
MODES = {"financiality": "aven-finance", "wellness": "aven-wellness"}
SIZES = {"financiality": 36, "wellness": 267}
ALL = {**MODES, "lifePlanning": "aven-life", "default": "aven-general"}


def sha(f):
    with Path(f).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(f):
    return json.loads(f.read_text(encoding="utf8"))


def write(f, value):
    tmp = f.with_suffix(".pending")
    tmp.write_text(json.dumps(value, indent=2), encoding="utf8")
    tmp.replace(f)


def require(ok, error):
    if not ok:
        raise RuntimeError(error)


def guard(port):
    lock = socket.socket()
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        lock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        lock.bind(("127.0.0.1", port))
    except OSError:
        lock.close()
        raise
    return lock


def source_weight(folder, mode, run, total):
    base = folder / ALL[mode]
    state = read(base / "progress.json")
    require(state["run"] == run and state["mode"] == mode, "Wrong parent run or mode")
    require(state["seen"] == state["total"] == total and state["steps"] > 0, "Adapter unfinished")
    require(state["layers"] == list(range(22, 28)), "Wrong target layers")
    paths = [slot if mode == "default" else slot + "/" + mode for slot in "ab"]
    require(state["checkpoint"] in paths, "Unexpected checkpoint location")
    target = base / state["checkpoint"] / "adapter_model.safetensors"
    require(sha(target) == state["sha"], "Weight mismatch")
    return state, target


def preflight():
    meta = read(OUT / "dataset.json")
    parent_id = sha(PARENT / "dataset.json") + sha(HERE / "scale_train.py") + sha(HERE / "train.py")
    require(meta["parent"] == parent_id == (PARENT / "training.lock").read_text(), "Changed parent")
    require(meta["tokenizer"] == sha(HERE / "private" / "Qwen3-0.6B" / "tokenizer.json"), "Changed tokenizer")
    require(sha(OUT / "GSM8K-LICENSE") == meta["gsm_license"], "Missing license")
    for split, n in (("train", 2000), ("dev", 32), ("test", 32)):
        info = meta["splits"][split]
        require(info["modes"] == {m: n for m in MODES} and info["n"] == n*2, "Wrong split sizes")
        require(sha(OUT / (split + ".jsonl")) == info["sha"], "Changed split")
    sources = {m: source_weight(PARENT, m, parent_id, SIZES[m]) for m in MODES}
    stamp = [sha(OUT / "dataset.json"), sha(__file__), sha(HERE / "balance_train.py"),
             sha(HERE / "base.py")] + [s["sha"] for s, _ in sources.values()]
    fingerprint = hashlib.sha256("".join(stamp).encode()).hexdigest()
    lock = OUT / "training.lock"
    if lock.exists():
        require(lock.read_text() == fingerprint, "Cannot mix training runs")
    return meta, sources, fingerprint


def ready(meta):
    progress = read(PARENT / "status.json")
    require(progress["run"] == meta["parent"] and progress["total"] == 10000, "Wrong parent job")
    if progress["mode"] != "finished":
        return False
    require(progress["completed"] == 10000, "Inconsistent completed count")
    totals = read(PARENT / "dataset.json")["splits"]["train"]["modes"]
    require(progress["modes"] == {k:[v, v] for k, v in totals.items()}, "Unfinished parent")
    return True


def paused():
    return any((folder / "pause").exists() for folder in (PARENT, OUT))


def queue():
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    meta, sources, run = preflight()
    print("Verified 4,000 additional training pairs and two parent adapters", run, flush=True)
    if "--check" in sys.argv:
        print("Parent completed:", ready(meta))
        return
    record = OUT / "queue.json"
    def mark(state, **extra):
        write(record, dict(run=run, pid=os.getpid(), state=state, updated=time.time(), **extra))
        print(state, extra, flush=True)
    try:
        previous = None
        while True:
            if paused():
                mark("paused")
                return
            if ready(meta):
                try:
                    shared = guard(18793)
                    break
                except OSError as e:
                    if getattr(e, "winerror", None) not in (10048, 10013) and e.errno != 98:
                        raise
            status = PARENT / "status.json"
            n = read(status)["completed"]
            state = "check_parent" if time.time()-status.stat().st_mtime > 5400 else "waiting"
            if previous != (state, n):
                mark(state, parent_completed=n, parent_total=10000)
                previous = (state, n)
            time.sleep(45)
        with shared:
            require(preflight()[2] == run and ready(meta), "Inputs changed while waiting")
            if paused():
                mark("paused")
                return
            (OUT / "training.lock").write_text(run)
            mark("training")
            os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", WANDB_DISABLED="true")
            for k in tuple(os.environ):
                if "GEMINI" in k or k in ("GOOGLE_API_KEY", "OPENAI_API_KEY", "HF_TOKEN"):
                    del os.environ[k]
            def offline(event, args):
                if event in ("socket.connect", "socket.sendto"):
                    raise PermissionError("Offline specialist training")
            sys.addaudithook(offline)
            from balance_train import fit
            if fit(meta, sources, run):
                mark("finished")
            else:
                mark("paused")
    except Exception as e:
        mark("failed", error=type(e).__name__)
        raise


if __name__ == "__main__":
    with guard(18795):
        queue()
