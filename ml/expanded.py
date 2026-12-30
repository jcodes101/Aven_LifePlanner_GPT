"""Resolve only a complete, locally verified set of four final checkpoints."""
import math
from balance_queue import PARENT, OUT, MODES, ALL, read, sha, preflight, ready, source_weight, require


def check_generation(mode, state, result):
    require(result["mode"]==mode and result["run"]==state["run"] and result["sha"]==state["sha"],
            "Generation report does not match checkpoint")
    require(result["socket_connections"]=="blocked" and result["adapted"].strip() and result["tokens"]>0,
            "Missing offline generation")
    require(math.isfinite(result["max_logit_delta"]) and result["max_logit_delta"]>0, "No adapter effect")


def resolve():
    queue = OUT / "queue.json"
    require(queue.is_file() and read(queue)["state"]=="finished",
            "Expanded adapters are not ready. Check ml/private/scale/specialists-v1/queue.json.")
    meta, sources, run = preflight()
    require(ready(meta) and read(queue)["run"]==run, "Mismatch with original training run")
    status = read(OUT/"status.json")
    require(status["mode"]=="finished" and status["run"]==run and status["completed"]==status["total"]==4000,
            "Supplement incomplete")
    paths = {}
    counts = read(PARENT/"dataset.json")["splits"]["train"]["modes"]
    for m in ALL:
        if m in MODES:
            s, weight = source_weight(OUT, m, run, 2000)
            require(s["parent"]==sources[m][0]["sha"] and s["steps"]==500, "Wrong specialist lineage")
            result = read(OUT/("test-"+m+".json"))
            require(result["mode"]==m and result["run"]==run and result["sha"]==s["sha"] and result["n"]==32,
                    "Missing holdout report")
            require(all(math.isfinite(result[k]) and result[k]>0 for k in ("base","parent","final")),
                    "Invalid holdout loss")
        else:
            s, weight = source_weight(PARENT, m, meta["parent"], counts[m])
        check_generation(m, s, read(OUT/("generation-"+m+".json")))
        config = read(weight.parent/"adapter_config.json")
        require(config["peft_type"]=="LORA" and config["task_type"]=="CAUSAL_LM" and
                config["layers_to_transform"]==list(range(22,28)) and config["r"]==8 and
                config["lora_alpha"]==16 and set(config["target_modules"])=={"q_proj","v_proj"} and
                not config.get("modules_to_save") and config["bias"]=="none", "Unexpected LoRA")
        paths[m] = weight.parent, s
    require(len({s["sha"] for _,s in paths.values()})==4, "Expected four independent weights")
    return paths


if __name__=="__main__":
    try:
        for mode, (_, state) in resolve().items():
            print(mode, state["sha"])
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        raise SystemExit(str(error))
