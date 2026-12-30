"""Verify a separate standalone FP32 export for each pilot."""
import gc, shutil, time
from train import ROOT, BASE, REV, SHA, MODES, QUESTIONS, SYSTEM, PeftModel, AutoTokenizer, load, digest, torch, json, prompt
from transformers import AutoModelForCausalLM

def scores(model,tok,mode):
    ids = prompt(tok,[dict(role="system",content=SYSTEM[mode]),dict(role="user",content=QUESTIONS[mode])])
    with torch.inference_mode():
        return model.eval()(torch.tensor([ids])).logits[0,-1].clone()

def export(mode,name):
    started=time.monotonic()
    src=ROOT/name
    out=ROOT/"merged"/name
    meta=json.loads((src/"manifest.json").read_text())
    assert meta["mode"]==mode and meta["base"]==REV and meta["weights"]==SHA
    assert meta["sha"]==digest(src/"adapter_model.safetensors")
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    pair=PeftModel.from_pretrained(load(),src)
    expected=scores(pair,tok,mode)
    model=pair.merge_and_unload(safe_merge=True)
    model.save_pretrained(out,safe_serialization=True)
    tok.save_pretrained(out)
    shutil.copyfile(BASE/"LICENSE",out/"LICENSE")
    del model,pair,tok
    gc.collect()
    tok=AutoTokenizer.from_pretrained(out,local_files_only=True)
    standalone=AutoModelForCausalLM.from_pretrained(out,local_files_only=True,use_safetensors=True,torch_dtype=torch.float32)
    actual=scores(standalone,tok,mode)
    error=(actual-expected).abs().max().item()
    torch.testing.assert_close(actual,expected,rtol=1e-4,atol=1e-3)
    meta.update(max_logit_error=error,export_seconds=time.monotonic()-started,merged_sha=digest(out/"model.safetensors"))
    (out/"provenance.json").write_text(json.dumps(meta,indent=2))
    print(mode,error,meta["export_seconds"],flush=True)

if __name__=="__main__":
    for mode,name in MODES.items():
        export(mode,name)
        gc.collect()
