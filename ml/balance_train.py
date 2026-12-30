"""Second pass on new examples only. Launch through balance_queue.py."""
import json
import math
import time
from collections import Counter
from peft import get_peft_model, get_peft_model_state_dict, set_peft_model_state_dict, LoraConfig, TaskType
from safetensors.torch import load_file
from base import torch, BASE, REV, SHA, load, AutoTokenizer, prompt
from train import SYSTEM, QUESTIONS, encode, loss
from scale_train import measured_loss, evaluate, save_adapter, LAYERS, SEED, BATCH, BLOCK
from balance_queue import PARENT, OUT, ALL, MODES, read, write, require, sha, paused, source_weight

LR = 0.00004


def records(split, meta):
    path = OUT / (split + ".jsonl")
    require(sha(path) == meta["splits"][split]["sha"], "Changed data")
    with path.open(encoding="utf8") as rows:
        data = [json.loads(line) for line in rows]
    require(Counter(r["mode"] for r in data) == meta["splits"][split]["modes"], "Bad counts")
    require(all(r["split"] == split for r in data), "Mixed splits")
    return {m: [r for r in data if r["mode"] == m] for m in MODES}


def restore(net, mode, path):
    values = load_file(str(path))
    require(len(values) == 4*len(LAYERS), "Incomplete LoRA")
    set_peft_model_state_dict(net, values, adapter_name=mode)
    current = get_peft_model_state_dict(net, adapter_name=mode, save_embedding_layers=False)
    require(set(values) == set(current), "Unexpected adapter keys")
    for k, v in values.items():
        require(torch.isfinite(v).all().item() and torch.equal(v, current[k]), "Adapter reload mismatch")


@torch.no_grad()
def probe(net, tok, mode, state):
    net.eval()
    net.set_adapter(mode)
    messages = [dict(role="system", content=SYSTEM[mode]), dict(role="user", content=QUESTIONS[mode])]
    x = torch.tensor([prompt(tok, messages)])
    def sample():
        result = net.generate(input_ids=x, attention_mask=torch.ones_like(x), max_new_tokens=96,
                              do_sample=False, pad_token_id=tok.eos_token_id, use_cache=True)
        ids = result[0, x.size(1):]
        text = tok.decode(ids, skip_special_tokens=True).strip()
        require(bool(text), "Empty generation")
        logits = net(input_ids=x, logits_to_keep=1, use_cache=False).logits[0, -1].float()
        return text, len(ids), logits
    reply, tokens, logits = sample()
    with net.disable_adapter():
        plain, _, baseline = sample()
    delta = float((logits-baseline).abs().max())
    require(math.isfinite(delta) and delta > 0, "No measurable change from the base")
    write(OUT / ("generation-" + mode + ".json"),
          dict(mode=mode, run=state["run"], sha=state["sha"], question=QUESTIONS[mode],
               adapted=reply, base=plain, tokens=tokens, max_logit_delta=delta, same_text=reply==plain,
               sampling="greedy", socket_connections="blocked", evidence="diagnostic prompt only"))


def fit(meta, sources, run):
    train = records("train", meta)
    dev = records("dev", meta)
    keys = [r["family"] for dataset in (train, dev) for pool in dataset.values() for r in pool]
    require(len(keys) == len(set(keys)), "Family collision")
    torch.manual_seed(SEED)
    tok = AutoTokenizer.from_pretrained(BASE, local_files_only=True)
    base = load()
    versions = [(p, p._version) for p in base.parameters()]
    config = LoraConfig(task_type=TaskType.CAUSAL_LM, r=8, lora_alpha=16, lora_dropout=.05,
                        target_modules=["q_proj","v_proj"], layers_to_transform=LAYERS)
    opts, params, states, checks = {}, {}, {}, {}
    for i, m in enumerate(MODES):
        ref, parent_file = sources[m]
        require(ref["base"] == REV and ref["weights"] == SHA, "Wrong base")
        if i == 0:
            net = get_peft_model(base, config, adapter_name=m)
        else:
            net.add_adapter(m, config)
        net.set_adapter(m)
        params[m] = [p for p in net.parameters() if p.requires_grad]
        require(sum(p.numel() for p in params[m]) == ref["parameters"], "Wrong trainable parameter count")
        require(all("lora_" in n and "."+m+"." in n for n,p in net.named_parameters() if p.requires_grad),
                "Trainable parameter outside selected adapter")
        opts[m] = torch.optim.AdamW(params[m], lr=LR)
        checks[m] = [encode(tok, m, r["messages"]) for r in dev[m]]
        dest = OUT / MODES[m]
        dest.mkdir(exist_ok=True)
        record = dest / "progress.json"
        if record.exists():
            s = read(record)
            require(s["run"] == run and s["mode"] == m and s["parent"] == ref["sha"], "Wrong run")
            require(s["checkpoint"] in ["a/"+m, "b/"+m], "Wrong slot")
            slot = dest / s["checkpoint"]
            require(sha(slot/"adapter_model.safetensors") == s["sha"] and sha(slot/"optimizer.pt") == s["optimizer"],
                    "Bad resume snapshot")
            restore(net, m, slot/"adapter_model.safetensors")
            opts[m].load_state_dict(torch.load(slot/"optimizer.pt", map_location="cpu", weights_only=True))
        else:
            restore(net, m, parent_file)
            with torch.no_grad():
                net.eval()
                first = checks[m][0]
                torch.testing.assert_close(measured_loss(net, first), loss(net, first), atol=.0001, rtol=.0001)
                parent_loss = evaluate(net, checks[m])
            s = dict(mode=m, run=run, base=REV, weights=SHA, parent=ref["sha"], parent_seen=ref["seen"],
                     seed=SEED, device="cpu", layers=LAYERS, parameters=ref["parameters"], seen=0, tokens=0,
                     steps=0, elapsed=0, total=len(train[m]), dev_parent=parent_loss, dev_n=len(dev[m]), history=[])
        states[m] = s
        print(m, s["seen"], s["total"], "development loss at initialization", s["dev_parent"], flush=True)

    def status(phase):
        n = sum(a["seen"] for a in states.values())
        total = sum(a["total"] for a in states.values())
        elapsed = sum(a["elapsed"] for a in states.values())
        value = dict(run=run, mode=phase, completed=n, total=total, elapsed=elapsed,
                     eta_seconds=(total-n)*elapsed/n if n else None, tokens=sum(a["tokens"] for a in states.values()),
                     modes={m:[a["seen"],a["total"]] for m,a in states.items()})
        write(OUT/"status.json", value)
        print(json.dumps(value), flush=True)

    status("starting")
    while any(s["seen"] < s["total"] for s in states.values()):
        for index, m in enumerate(MODES):
            if paused():
                return False
            s = states[m]
            if s["seen"] == s["total"]:
                continue
            net.set_adapter(m)
            net.train()
            opt = opts[m]
            group = train[m][s["seen"]:s["seen"]+(16 if s["seen"]==0 else BLOCK)]
            start = time.monotonic()
            for i in range(0, len(group), BATCH):
                mini = group[i:i+BATCH]
                torch.manual_seed(SEED + s["steps"]*11 + index)
                opt.zero_grad(set_to_none=True)
                rate = LR*min(1,(s["steps"]+1)/10)*(1-.8*s["seen"]/s["total"])
                for pg in opt.param_groups:
                    pg["lr"] = rate
                for row in mini:
                    x,y = encode(tok, m, row["messages"])
                    require(x.numel() == row["length"] and int((y!=-100).sum()) == row["tokens"], "Token drift")
                    value = measured_loss(net, (x,y))/len(mini)
                    require(torch.isfinite(value).item(), "Nonfinite loss")
                    value.backward()
                torch.nn.utils.clip_grad_norm_(params[m], 1, error_if_nonfinite=True)
                opt.step()
                s["steps"] += 1
                s["seen"] += len(mini)
                s["tokens"] += sum(r["tokens"] for r in mini)
                if s["steps"]%4 == 0:
                    print(m, s["seen"], "of", s["total"], flush=True)
            require(all(p._version==v for p,v in versions), "Base changed")
            root = OUT / MODES[m]
            slot = "b" if s.get("checkpoint","").startswith("a") else "a"
            dest = save_adapter(net, m, root/slot)
            torch.save(opt.state_dict(), dest/"optimizer.pt")
            s.update(checkpoint=dest.relative_to(root).as_posix(), sha=sha(dest/"adapter_model.safetensors"),
                     optimizer=sha(dest/"optimizer.pt"))
            require(s["sha"] != s["parent"], "No adapter change")
            if s["seen"] in (16, s["total"]) or (s["seen"]-16)%512 == 0:
                value = evaluate(net, checks[m])
                require(math.isfinite(value), "Nonfinite development loss")
                s["history"].append([s["seen"],value])
                if value < s.get("best_loss",math.inf):
                    best = save_adapter(net,m,root/"best")
                    s.update(best_loss=value, best_at=s["seen"], best_sha=sha(best/"adapter_model.safetensors"))
            s["elapsed"] += time.monotonic()-start
            write(root/"progress.json", s)
            status(m)
    status("verification")
    test = records("test", meta)
    for m in ALL:
        if paused():
            return False
        if m in MODES:
            s, path = source_weight(OUT, m, run, len(train[m]))
        else:
            net.add_adapter(m, config)
            n = read(PARENT/"dataset.json")["splits"]["train"]["modes"][m]
            s, path = source_weight(PARENT, m, meta["parent"], n)
        net.set_adapter(m)
        restore(net, m, path)
        if m in MODES:
            examples = [encode(tok, m, r["messages"]) for r in test[m]]
            final_loss = evaluate(net, examples)
            with net.disable_adapter():
                base_loss = evaluate(net, examples)
            restore(net, m, sources[m][1])
            parent_loss = evaluate(net, examples)
            restore(net, m, path)
            require(all(math.isfinite(v) for v in (base_loss,parent_loss,final_loss)), "Nonfinite test loss")
            write(OUT/("test-"+m+".json"), dict(mode=m, run=run, sha=s["sha"], n=len(examples),
                  base=base_loss, parent=parent_loss, final=final_loss, metric="mean assistant-token cross entropy"))
        probe(net, tok, m, s)
    status("finished")
    return True
