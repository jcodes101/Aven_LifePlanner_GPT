"""Offline checks for the portable release. Never fits a model or reads training examples."""
import argparse
import json
import os
import secrets
from pathlib import Path
import time

os.environ.update(AVEN_RUN="portable", AVEN_WORKER_TOKEN=secrets.token_hex(32),
                  HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
for key in list(os.environ):
    if "GEMINI" in key or key in ("GOOGLE_API_KEY","OPENAI_API_KEY","HF_TOKEN"):
        del os.environ[key]

from portable import HOME, RELEASE, WEIGHT, require
from worker import available, expanded, model, tok, prompt, torch, SYSTEM, MODES
from peft import get_peft_model_state_dict
from safetensors.torch import load_file

# Development probes for human review, separate from the held-out loss sets.
CASES = {
    "default": "I want to start a small service business. Give one low-cost test I can run this week and the exact question to ask a potential customer.",
    "lifePlanning": "I have exactly 35 minutes to study tonight. Give two numbered study steps with a duration for each. They must total 35 minutes.",
    "financiality": "One pack costs $9 for 3 folders. Another costs $14 for 7 folders. Calculate both prices per folder and say which is cheaper.",
    "wellness": "I have four minutes and must stay seated. Suggest two quiet activities, two minutes each."
}


def check_loaded():
    require(set(CASES) == set(available) == set(MODES), "Incomplete local worker")
    for mode, (name, _, sha) in RELEASE.items():
        require(MODES[mode]==name and available[mode]==sha, "Wrong release in worker")
        model.set_adapter(name)
        model.eval()
        require(model.active_adapter==name, "Wrong adapter selected")
        saved = load_file(str(expanded[mode][0]/WEIGHT))
        actual = get_peft_model_state_dict(model, adapter_name=name, save_embedding_layers=False)
        require(len(saved)==24 and set(saved)==set(actual), "Unexpected LoRA keys")
        for key in saved:
            require(torch.isfinite(actual[key]).all().item() and torch.equal(actual[key], saved[key]),
                    "Loaded values do not match " + mode)
        print("Verified", mode, sha[:12], "24 tensors", flush=True)


@torch.inference_mode()
def sample(x):
    result = model.generate(input_ids=x, attention_mask=torch.ones_like(x), do_sample=False,
                            max_new_tokens=160, use_cache=True, pad_token_id=tok.eos_token_id)
    tail = result[0, x.shape[1]:]
    reply = tok.decode(tail,skip_special_tokens=True).strip()
    require(reply, "Empty reply")
    return dict(text=reply, tokens=len(tail), hit_cap=len(tail)==160 and int(tail[-1])!=tok.eos_token_id)


def questions(path):
    if path is None:
        return list(CASES.items())
    require(path.stat().st_size <= 1_000_000, "Evaluation file is too large")
    items = json.loads(path.read_text(encoding="utf-8-sig"))
    require(isinstance(items, list) and 1 <= len(items) <= 100, "Use a list of 1 to 100 questions")
    cases = []
    for i, item in enumerate(items, 1):
        require(isinstance(item, dict) and set(item)=={"mode","question"}, f"Malformed item {i}")
        mode, query = item["mode"], item["question"]
        require(isinstance(mode,str) and mode in CASES and isinstance(query,str)
                and 0 < len(query.strip()) <= 1500 and "<|" not in query
                and not set(tok.all_special_ids).intersection(tok.encode(query, add_special_tokens=False)),
                f"Invalid mode or question at item {i}")
        cases.append((mode,query.strip()))
    require(len(set(cases)) == len(cases), "Remove duplicate questions within each mode")
    return cases


def compare(path):
    records, key = [], {}
    for i, (mode, question) in enumerate(questions(path), 1):
        case_id = str(i) + "-" + mode
        model.set_adapter(MODES[mode])
        model.eval()
        messages = [dict(role="system",content=SYSTEM[mode]),dict(role="user",content=question)]
        x = torch.tensor([prompt(tok, messages)])
        with model.disable_adapter():
            base = sample(x)
        tuned = sample(x)
        flipped = secrets.randbelow(2)
        a,b = (tuned,base) if flipped else (base,tuned)
        records.append(dict(id=case_id, mode=mode, question=question, A=a, B=b))
        key[case_id] = dict(tuned="A" if flipped else "B", sha=available[mode])
        print(case_id, question, flush=True)
        for letter, reply in (("A",a),("B",b)):
            print(letter, "[token limit]" if reply["hit_cap"] else "", reply["text"], flush=True)
    folder = HOME / ("comparison-" + time.strftime("%Y%m%d-%H%M%S"))
    folder.mkdir()
    for name, data in (("answers",records),("key",key)):
        (folder/(name+".json")).write_text(json.dumps(data,indent=2),encoding="utf8")
    with (folder/"ratings.csv").open("w",encoding="utf8") as sheet:
        sheet.write("id,reply,correct,complete,respects_constraints,actionable,notes\n")
        for case in records:
            for letter in ("A","B"):
                sheet.write(f"{case['id']},{letter},,,,,\n")
    print("Score answers.json before opening key.json in", folder)


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    choice = parser.add_mutually_exclusive_group(required=True)
    choice.add_argument("--load-only", action="store_true")
    choice.add_argument("--compare", action="store_true")
    parser.add_argument("--cases", type=Path, help="Private JSON list of mode and question pairs")
    args = parser.parse_args()
    check_loaded()
    if args.compare:
        compare(args.cases)
