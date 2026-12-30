"""Set up a Windows CPU inference copy. Never run any training commands."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import venv
import zipfile
from portable import HOME, ML, PROJECT, ensure_base, install_adapters, require, reuse_base


def run(*cmd):
    subprocess.run([str(s) for s in cmd], cwd=PROJECT, check=True)


def python_in(folder):
    return folder / ("Scripts/python.exe" if os.name=="nt" else "bin/python")


def dependencies(offline):
    # Use the research environment only if it is already complete. Never install into it.
    requirements = ML / "requirements-inference.txt"
    check = """from importlib.metadata import version
from pathlib import Path
import sys
for line in Path(sys.argv[1]).read_text().splitlines():
    name, wanted = line.split('==')
    if version(name).split('+')[0] != wanted:
        sys.exit(1)
"""
    dedicated = HOME / "venv"
    py = python_in(dedicated)
    for candidate in (py, python_in(ML / ".venv")):
        if candidate.is_file() and subprocess.run([candidate,"-c",check,requirements],
                                                 stderr=subprocess.DEVNULL).returncode==0:
            if candidate == py or not py.exists():
                return candidate
    require(not offline, "Offline setup needs the inference dependencies already installed")
    if not py.is_file():
        print("Creating separate inference environment", flush=True)
        venv.EnvBuilder(with_pip=True).create(dedicated)
    run(py, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:",
        "--no-input", "-r", requirements)
    run(py, "-c", check, requirements)
    return py


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="local private adapter ZIP")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--use-base", type=Path, help="reuse a verified local Qwen folder in place for portable inference")
    source.add_argument("--base-from", type=Path, help="copy a verified Qwen3-0.6B directory")
    parser.add_argument("--offline", action="store_true", help="require installed dependencies and local base")
    args = parser.parse_args()
    require(sys.version_info[:2] == (3,11), "Use Python 3.11 for the tested inference environment")
    npm = shutil.which("npm.cmd" if os.name=="nt" else "npm")
    require(npm and shutil.which("node"), "Install Node 22.9+ with npm")
    run("node", "-e", "const [a,b]=process.versions.node.split('.').map(Number);if(a<22||a===22&&b<9)throw Error('Node 22.9+ required')")
    install_adapters(args.archive)
    print("Verified all four adapter files", flush=True)
    if args.use_base:
        reuse_base(args.use_base)
    else:
        ensure_base(args.base_from, args.offline)
    py = dependencies(args.offline)
    if not (PROJECT / "node_modules").exists():
        require(not args.offline, "Run npm ci before offline setup")
        run(npm, "ci", "--no-fund","--no-audit")
    run(npm, "run", "build:server")
    run(py, ML / "portable_probe.py", "--load-only")
    print("Ready. Run node local.mjs --portable or node local.mjs --portable --smoke")


if __name__=="__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
