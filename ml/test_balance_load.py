"""Exercise PEFT adapter loading against the actual architecture without a second resident base."""
import os
import sys
from pathlib import Path
os.environ.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
def offline(event, args):
    if event in ("socket.connect","socket.sendto"):
        raise RuntimeError("Offline check")
sys.addaudithook(offline)
from balance_queue import preflight, ALL, PARENT, read, sha, require
from expanded import check_generation
from balance_train import restore, LAYERS
from base import BASE, AutoModelForCausalLM, AutoConfig, torch
from peft import LoraConfig, TaskType, get_peft_model


def main():
    meta, sources, _ = preflight()
    cfg = AutoConfig.from_pretrained(BASE,local_files_only=True)
    with torch.device("meta"):
        base = AutoModelForCausalLM.from_config(cfg, torch_dtype=torch.float32)
    require(all(p.is_meta and p.dtype==torch.float32 for p in base.parameters()), "Avoid a second full CPU model")
    config=LoraConfig(task_type=TaskType.CAUSAL_LM,r=8,lora_alpha=16,lora_dropout=.05,
                      target_modules=["q_proj","v_proj"],layers_to_transform=LAYERS)
    for i, (m, folder) in enumerate(ALL.items()):
        if m in sources:
            state, path = sources[m]
        else:
            root = PARENT/folder
            state = read(root/"progress.json")
            path = root/state["checkpoint"]/"adapter_model.safetensors"
        require(sha(path)==state["sha"] and state["run"]==meta["parent"], "Invalid live checkpoint")
        if i==0:
            net=get_peft_model(base,config,adapter_name=m)
        else:
            net.add_adapter(m,config)
        net.set_adapter(m)
        for name,mod in net.named_modules():
            if "lora_" in name and name.endswith("."+m) and isinstance(mod, torch.nn.Linear):
                mod.to_empty(device="cpu")
        restore(net,m,path)
        require(all(p.is_meta for n,p in net.named_parameters() if "lora_" not in n), "Base unexpectedly materialized")
        require(sum(p.numel() for p in net.parameters() if p.requires_grad)==state["parameters"], "Parameters")
        print("PEFT adapter state verified",m,state["seen"],state["sha"][:12],flush=True)
        try:
            check_generation(m,state,dict(mode=m,run=state["run"],sha="wrong"))
        except RuntimeError:
            continue
        raise AssertionError("Mismatched probe accepted")


if __name__=="__main__":main()
