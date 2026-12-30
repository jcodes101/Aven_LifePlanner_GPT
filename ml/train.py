"""Small, explicitly selected OpenAssistant pilot. Only final replies carry loss."""
import sys, time, socket, math
from base import BASE, ROOT, REV, SHA, MODES, digest, prompt, load, torch, AutoTokenizer, json, psutil
from peft import LoraConfig, TaskType, get_peft_model, PeftModel

SELECT = {
    "lifePlanning":"b957ffa3 2861535b 154db092 839a6995",
    "financiality":"1bd141d4 72f6315a",
    "wellness":"c9e782b7",
    "default":"896b6c3c 01505c0f 7a3ee215 71013cf0 5d091ea7 7cbb2dbd"
}
SYSTEM = dict(default="Respond directly. Ask a clarification if needed.",
              lifePlanning="Help plan feasible steps around constraints.",
              financiality="Explain confirmed costs and trade-offs. Ask for missing amounts.",
              wellness="Suggest non-clinical routines around available time and preferences.")
QUESTIONS = dict(default="How can I politely decline a dinner invitation?",lifePlanning="I have two evenings to prepare for a math quiz. How should I divide them?",financiality="Compare $12 for 4 notebooks with $16 for 8. Which costs less per notebook?",wellness="I have ten quiet minutes before breakfast. Suggest a gentle morning routine.")

def encode(tok,mode,msg):
    ids=prompt(tok,[dict(role="system",content=SYSTEM[mode])]+msg[:-1])
    text=msg[-1]["content"]
    tail=tok.encode(text,add_special_tokens=False)+[tok.eos_token_id]
    assert tok.decode(tail[:-1])==text and len(tail)>1 and tok.eos_token=="<|im_end|>"
    assert len(ids)+len(tail)<=768 and not set(tail[:-1])&set(tok.all_special_ids)
    return torch.tensor([ids+tail]),torch.tensor([[-100]*len(ids)+tail])

def loss(model,pair):
    ids,labels=pair
    return model(input_ids=ids,labels=labels,use_cache=False).loss

def pilot():
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    data=ROOT/"pairs.jsonl"
    rows=[json.loads(line) for line in data.read_text().splitlines()]
    batches={}
    for mode in MODES:
        subset=[r for r in rows if r["split"]=="train" and r["mode"]==mode and r["tree"][:8] in SELECT[mode].split()]
        assert len(subset)==len(SELECT[mode].split()),mode
        batches[mode]=sorted([encode(tok,mode,r["messages"]) for r in subset],key=lambda p:p[0].numel())
        print(mode,[p[0].numel() for p in batches[mode]],flush=True)
    model=load("--stream" in sys.argv)
    print("Base verified",flush=True)
    for mode in ["probe",*MODES]:
        path=ROOT/MODES.get(mode,"probe")
        pairs=batches.get(mode,batches["lifePlanning"][:1])
        fingerprint=digest(data)+digest(__file__)
        record=path/"manifest.json"
        if record.exists():
            meta=json.loads(record.read_text())
            assert meta["run"]==fingerprint and meta["sha"]==digest(path/"adapter_model.safetensors")
            continue
        torch.manual_seed(495)
        t=time.monotonic()
        config=LoraConfig(task_type=TaskType.CAUSAL_LM,r=8,lora_alpha=16,lora_dropout=.05,
                          target_modules=["q_proj","v_proj"],layers_to_transform=[26,27])
        net=get_peft_model(model,config)
        params=[p for n,p in net.named_parameters() if p.requires_grad]
        assert params and all("lora_" in n for n,p in net.named_parameters() if p.requires_grad)
        before=[p.detach().clone() for p in params]
        opt=torch.optim.AdamW(params,lr=.001 if mode=="probe" else .0002)
        net.train()
        losses=[]
        for pair in (pairs*4 if mode=="probe" else pairs):
            opt.zero_grad(set_to_none=True)
            l=loss(net,pair)
            l.backward()
            torch.nn.utils.clip_grad_norm_(params,1,error_if_nonfinite=True)
            opt.step()
            losses.append(l.item())
            print(mode,len(losses),l.item(),time.monotonic()-t,flush=True)
        delta=sum((a-b.detach()).abs().sum().item() for a,b in zip(before,params))
        assert delta>0 and all(map(math.isfinite,losses))
        if mode=="probe":
            assert losses[-1]<losses[0]
        else:
            net.save_pretrained(path,safe_serialization=True,save_embedding_layers=False)
            meta=dict(mode=mode,base=REV,weights=SHA,sha=digest(path/"adapter_model.safetensors"),
                      steps=len(losses),losses=losses,seconds=time.monotonic()-t,run=fingerprint,
                      tokens=sum((y!=-100).sum().item() for _,y in pairs),seed=495,
                      parameters=sum(p.numel() for p in params),delta=delta,device="cpu",state="pilot")
            record.write_text(json.dumps(meta,indent=2))
        model=net.unload()
        del net,opt,params,before
    verify(model,tok)

@torch.inference_mode()
def verify(model,tok):
    for mode,name in MODES.items():
        path=ROOT/name
        meta=json.loads((path/"manifest.json").read_text())
        assert meta["mode"]==mode and meta["sha"]==digest(path/"adapter_model.safetensors")
        ids=torch.tensor([prompt(tok,[dict(role="system",content=SYSTEM[mode]),dict(role="user",content=QUESTIONS[mode])])])
        model.eval()
        def sample(m):
            out=m.generate(ids,max_new_tokens=64,do_sample=False,pad_token_id=tok.eos_token_id)
            return tok.decode(out[0,ids.size(1):],skip_special_tokens=True)
        original=model(ids).logits[0,-1].clone()
        base=sample(model)
        net=PeftModel.from_pretrained(model,path).eval()
        change=(original-net(ids).logits[0,-1]).abs().max().item()
        assert change>0
        answer=sample(net)
        assert answer.strip()
        print(mode,change,ascii(answer),flush=True)
        (path/"verification.json").write_text(json.dumps(dict(change=change,base=base,answer=answer)))
        model=net.unload()

if __name__=="__main__":
    guard=socket.socket()
    guard.bind(("127.0.0.1",18793))
    if "--verify" in sys.argv:
        verify(load("--stream" in sys.argv),AutoTokenizer.from_pretrained(BASE,local_files_only=True))
    else:
        pilot()
