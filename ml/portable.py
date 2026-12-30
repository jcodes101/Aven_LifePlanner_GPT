"""Package and install the December 29 inference artifacts. Python 3.11+, standard library only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

ML = Path(__file__).resolve().parent
PROJECT = ML.parent
PRIVATE = ML / "private"
BASE = PRIVATE / "Qwen3-0.6B"
HOME = PRIVATE / "portable-v1"
INSTALLED = HOME / "adapters"
ARCHIVE = "Aven-Adapters-Dec29-v1.zip"
REV = "c1899de289a04d12100db370d81485cdf75e47ca"
MODEL = "Qwen/Qwen3-0.6B"
BASE_FILES = {
    "config.json": (726, "660db3b73d788119c04535e48cf9be5f55bc3100841a718637ae695b442f27dd"),
    "generation_config.json": (239, "2325da0f15bb848e018c5ae071b7943332e9f871d6b60e2ed22ca97d4cb993d2"),
    "tokenizer.json": (11422654, "aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4"),
    "tokenizer_config.json": (9732, "d5d09f07b48c3086c508b30d1c9114bd1189145b74e982a265350c923acd8101"),
    "LICENSE": (11343, "832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e"),
    "model.safetensors": (1503300328, "f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b"),
}
# Pin the exact four verified final runs independently of any values inside an archive.
RELEASE = {
    "lifePlanning": ("aven-life", 4872, "7cdfa82dd627aeb850f8058102199d536b8e75b65a98cee388cf690181301e89"),
    "financiality": ("aven-finance", 2036, "8ac851ac89ebf96e8f3c35c0a54d4b6b4c379f169d313974f79e524c66ad1653"),
    "wellness": ("aven-wellness", 2267, "e43dbc6bd8b649ef28070cec6ef6e5d391a20cf23e9e53afa10bca1b7bfab804"),
    "default": ("aven-general", 4825, "23736307bacb3ac2610e6af10cbdf2a895e8c4ec3ace5b664a7fca15ac658ea4"),
}
WEIGHT = "adapter_model.safetensors"
CONFIG = "adapter_config.json"
LORA = dict(base_model_name_or_path=MODEL, revision=REV, peft_type="LORA", task_type="CAUSAL_LM",
            inference_mode=True, bias="none", r=8, lora_alpha=16, lora_dropout=0.05,
            layers_to_transform=list(range(22,28)), target_modules=["q_proj","v_proj"])
NOTICE = (
    "Aven research adapters, December 29, 2026. For local evaluation only.\n"
    "Contains four LoRA adapters. The base model and tokenizer are separate.\n"
    f"Base: https://huggingface.co/{MODEL}/tree/{REV} (Apache-2.0)\n"
    "Keep this package private. Review source attribution and license obligations before sharing.\n"
    "See ml/RESULTS.md, ml/TRAINING.md and ml/SPECIALISTS.md in the matching dec30 checkout.\n"
    "Experimental outputs can omit constraints and contain errors.\n"
).encode()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def encode(obj):
    return (json.dumps(obj, sort_keys=True, indent=2) + "\n").encode()


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def metadata(mode):
    name, pairs, sha = RELEASE[mode]
    return dict(mode=mode, adapter=name, pairs=pairs, sha=sha, base=REV, weights=BASE_FILES["model.safetensors"][1])


def expected_files():
    manifest = dict(format="aven-inference-v1", base=MODEL, revision=REV,
                    adapters={m: metadata(m) for m in RELEASE})
    fixed = {"manifest.json": encode(manifest), "NOTICE.txt": NOTICE}
    for name, _, _ in RELEASE.values():
        fixed[name + "/" + CONFIG] = encode(LORA)
    specs = {p: (len(b), hashlib.sha256(b).hexdigest()) for p, b in fixed.items()}
    for name, _, sha in RELEASE.values():
        specs[name + "/" + WEIGHT] = (986192, sha)
    return fixed, specs


def regular(path):
    if path.is_symlink():
        return False
    info = path.stat()
    return not (getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def check_file(path, spec):
    length, sha = spec
    require(path.is_file() and regular(path) and path.stat().st_size == length and digest(path) == sha,
            f"Missing or changed file: {path}")


def read_archive(archive):
    require(archive.stat().st_size < 5_000_000, "Unexpected archive size")
    _, specs = expected_files()
    with zipfile.ZipFile(archive) as z:
        entries = z.infolist()
        require(len(entries) == len(specs) and {i.filename for i in entries} == set(specs),
                "Wrong release, missing, duplicate or extra archive member")
        result = {}
        for entry in entries:
            length, sha = specs[entry.filename]
            kind = stat.S_IFMT(entry.external_attr >> 16)
            require(entry.file_size == length and kind in (0, stat.S_IFREG)
                    and entry.compress_type == zipfile.ZIP_STORED and not (entry.flag_bits & 1),
                    "Unexpected archive member type or size")
            data = z.read(entry)
            require(len(data) == length and hashlib.sha256(data).hexdigest() == sha,
                    f"Checksum failed for {entry.filename}")
            result[entry.filename] = data
        return result


def export(archive):
    from expanded import resolve
    source = resolve()
    payload, specs = expected_files()
    for mode, (name, _, sha) in RELEASE.items():
        folder, state = source[mode]
        require(state["sha"] == sha and state["base"] == REV and
                state["weights"] == BASE_FILES["model.safetensors"][1], "Wrong trained release")
        cfg = json.loads((folder / CONFIG).read_text(encoding="utf8"))
        cfg["target_modules"] = sorted(cfg["target_modules"])
        for field, value in LORA.items():
            if field not in ("base_model_name_or_path", "revision"):
                require(cfg.get(field) == value, "Training configuration differs: " + field)
        key = name + "/" + WEIGHT
        check_file(folder / WEIGHT, specs[key])
        payload[key] = (folder / WEIGHT).read_bytes()
    if archive.exists():
        require(read_archive(archive) == payload, "Refusing to replace an existing bundle")
    else:
        archive.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=archive.parent) as temp:
            candidate = Path(temp) / ARCHIVE
            with zipfile.ZipFile(candidate, "w") as z:
                for key, data in sorted(payload.items()):
                    item = zipfile.ZipInfo(key, date_time=(2026, 12, 29, 0, 0, 0))
                    item.external_attr = (stat.S_IFREG | 0o600) << 16
                    z.writestr(item, data)
            require(read_archive(candidate) == payload, "Bundle verification failed")
            candidate.rename(archive)
    print(archive, archive.stat().st_size, "bytes, SHA-256", digest(archive))


def resolve(root=None):
    root = INSTALLED if root is None else root
    require(root.is_dir() and regular(root), "Run Setup-Aven.cmd with the private adapter ZIP first")
    _, specs = expected_files()
    expected = set(specs) | {v[0] for v in RELEASE.values()}
    found = set()
    for entry in root.iterdir():
        require(regular(entry), "Linked entries are not allowed")
        found.add(entry.name)
        if entry.is_dir():
            found.update(p.relative_to(root).as_posix() for p in entry.iterdir())
    require(found == expected, "Installed release has missing or unexpected entries")
    for name, spec in specs.items():
        check_file(root / name, spec)
    return {m: (root / RELEASE[m][0], metadata(m)) for m in RELEASE}


def publish(stage, root):
    # Use a sibling directory. Some removable Windows volumes reject cross-parent moves.
    for delay in (0, .25, 1, 2):
        time.sleep(delay)
        require(not root.exists(), f"Destination already exists: {root}")
        try:
            stage.rename(root)
            return
        except PermissionError:
            if os.name != "nt" or delay == 2:
                raise


def install_adapters(archive=None, root=None):
    root = INSTALLED if root is None else root
    if root.exists():
        if archive is not None:
            read_archive(archive)
        return resolve(root)
    if archive is None:
        candidates = [PRIVATE / ARCHIVE, PROJECT.parent / ARCHIVE]
        archive = next((p for p in candidates if p.is_file()), None)
    require(archive is not None, f"Supply --archive PATH to your private {ARCHIVE}")
    data = read_archive(archive)
    root.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root.parent) as temp:
        stage = Path(temp)
        for key in expected_files()[1]:
            target = stage / key
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data[key])
        resolve(stage)
        publish(stage, root)
    return resolve(root)


def runtime_base():
    pointer = HOME/"base-path.txt"
    if not pointer.exists():
        return BASE
    require(regular(pointer) and pointer.stat().st_size < 4096, "Invalid base pointer")
    source = Path(pointer.read_text(encoding="utf8").strip())
    require(source.is_absolute() and not str(source).startswith(("\\\\","//")), "Local base path required")
    return source


def reuse_base(source):
    source = source.resolve(strict=True)
    require(not str(source).startswith(("\\\\","//")), "Local base path required")
    verify_base(source)
    HOME.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME) as tmp:
        new = Path(tmp)/"location"
        new.write_text(str(source),encoding="utf8")
        new.replace(HOME/"base-path.txt")


def verify_base(root=None, include_weights=True):
    root = runtime_base() if root is None else root
    require(root.is_dir() and regular(root), "Missing or linked base directory")
    require({p.name for p in root.iterdir()} == set(BASE_FILES), "Unexpected or missing base model files")
    for name, spec in BASE_FILES.items():
        if name != "model.safetensors" or include_weights:
            check_file(root / name, spec)


def download(name, dest):
    size, expected = BASE_FILES[name]
    url = f"https://huggingface.co/{MODEL}/resolve/{REV}/{name}"
    for attempt in range(3):
        h, written = hashlib.sha256(), 0
        try:
            req = urllib.request.Request(url, headers={"User-Agent":"Aven-local-setup/1"})
            with urllib.request.urlopen(req, timeout=120) as response, dest.open("wb") as f:
                require(response.geturl().startswith("https://"), "Unexpected download protocol")
                while chunk := response.read(2**20):
                    written += len(chunk)
                    require(written <= size, "Oversized base file")
                    h.update(chunk)
                    f.write(chunk)
            require(written == size and h.hexdigest() == expected, "Base checksum failed for " + name)
            return
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            if attempt == 2:
                raise RuntimeError(f"Could not download {name}. Retry or supply --base-from PATH.") from exc
            time.sleep(2**attempt)


def ensure_base(source=None, offline=False, root=None):
    root = runtime_base() if root is None else root
    if root.exists():
        verify_base(root)
        print("Verified existing Qwen base and tokenizer")
        return
    require(not offline or source is not None, "Offline setup requires --base-from PATH or a verified base")
    if source is not None:
        verify_base(source)
    root.parent.mkdir(parents=True, exist_ok=True)
    require(shutil.disk_usage(root.parent).free > sum(n for n, _ in BASE_FILES.values()) + 100_000_000,
            "Insufficient free space for Qwen")
    with tempfile.TemporaryDirectory(dir=root.parent) as temp:
        stage = Path(temp)
        for name in BASE_FILES:
            print("Copying" if source else "Downloading", name, flush=True)
            if source:
                shutil.copyfile(source / name, stage / name)
            else:
                download(name, stage / name)
        verify_base(stage)
        publish(stage, root)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["export", "install", "verify"])
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--base-from", type=Path)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "export":
            export(args.archive or PROJECT.parent / ARCHIVE)
        else:
            if args.command == "install":
                install_adapters(args.archive)
                ensure_base(args.base_from, args.offline)
            else:
                verify_base()
            for mode, (_, meta) in resolve().items():
                print(mode, meta["pairs"], meta["sha"])
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error))
