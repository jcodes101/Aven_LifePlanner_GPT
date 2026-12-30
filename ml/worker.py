"""Aven local worker. No download path and no request-selected filenames."""
import os, time, re, secrets, socket, select, threading, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def local_only(event, args):
    if event == "socket.connect" and args[1][0] not in ("127.0.0.1", "::1"):
        raise PermissionError("Offline inference")
sys.addaudithook(local_only)
from coach import context, rejected
from train import BASE, ROOT, REV, SHA, MODES, SYSTEM, digest, load, prompt, torch, AutoTokenizer, json, PeftModel
from transformers import StoppingCriteria, StoppingCriteriaList

TOKEN = os.environ.pop("AVEN_WORKER_TOKEN")
if len(TOKEN)<32:
    raise RuntimeError("Missing session secret")
slots = threading.BoundedSemaphore(4)
lock = threading.Lock()
available = {}
started=time.monotonic()
expanded={}
if os.getenv("AVEN_RUN")=="expanded":
    from expanded import resolve
    expanded=resolve()
elif os.getenv("AVEN_RUN")=="portable":
    from portable import resolve
    expanded=resolve()
if os.getenv("AVEN_RUN")=="portable":
    from portable import runtime_base, verify_base
    from transformers import AutoModelForCausalLM
    location=runtime_base()
    verify_base(location)
    tok=AutoTokenizer.from_pretrained(location,local_files_only=True,trust_remote_code=False)
    model=AutoModelForCausalLM.from_pretrained(location,local_files_only=True,use_safetensors=True,
                                             trust_remote_code=False,torch_dtype=torch.float32)
else:
    tok=AutoTokenizer.from_pretrained(BASE,local_files_only=True)
    model=load()
for mode,name in MODES.items():
    path=ROOT/("coaching-v2" if os.getenv("AVEN_RUN")=="coaching-v2" else "")/name
    try:
        if expanded:
            path,meta=expanded[mode]
        else:
            meta=json.loads((path/"manifest.json").read_text())
        if (meta["mode"],meta["base"],meta["weights"],meta["sha"])!=(mode,REV,SHA,digest(path/"adapter_model.safetensors")):
            raise ValueError("Invalid manifest")
        if not available:
            model=PeftModel.from_pretrained(model,path,adapter_name=name)
        else:
            model.load_adapter(path,adapter_name=name)
        available[mode]=meta["sha"]
    except Exception as exc:
        if expanded:
            raise RuntimeError("Expanded adapter failed verification for "+name) from exc
        print(name,"unavailable",type(exc).__name__,flush=True)
model.eval()

class Disconnected(StoppingCriteria):
    def __init__(self,conn,until):
        self.conn,self.until=conn,until
    def __call__(self,*args,**kwargs):
        return time.monotonic()>self.until or bool(select.select([self.conn],[],[],0)[0])

risk=re.compile(r"\b(suicid\w*|kill myself|self.harm|diagnos\w*|prescri\w*|dosage|medication|stock picks?|invest in|buy shares|guaranteed returns?)\b",re.I)
extract='Return only JSON matching {"goals":[{"title":"goal","milestones":[{"title":"step","targetDate":null}]}]}. Use only goals stated by the user. Use null unless an exact ISO date was supplied.'
@torch.inference_mode()
def generate(body,stop):
    mode,task,msg,limit=(body[k] for k in ("mode","task","messages","limit"))
    if mode not in available:
        raise FileNotFoundError
    if task not in ("chat","compare","extract") or (task=="extract" and mode!="lifePlanning"):
        raise ValueError
    if not isinstance(msg,list) or not 1<=len(msg)<=41 or type(limit)!=int or not 1<=limit<=512:
        raise ValueError
    for x in msg:
        if x["role"] not in ("user","assistant") or not isinstance(x["content"],str) or re.search(r"<\||</?think|</?tool_call",x["content"]):
            raise ValueError
        if risk.search(x["content"]):
            raise ValueError
    instruction=SYSTEM[mode]
    if task!="extract" and len(msg)>1 and msg[-1]["role"]=="user":
        # Repeating the previous generated plan can dominate a short correction.
        # Retain prior user goals and exclude superseded assistant prose.
        if re.search(r"\b(actually|instead|correction|revise|update|changed)\b",msg[-1]["content"],re.I):
            earlier=[x["content"] for x in msg[:-1] if x["role"]=="user"]
            correction=msg[-1]["content"]
            duration=r"\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|sixty)[ -]+(?:minutes?|mins?|hours?|hrs?)\b"
            if re.search(duration,correction,re.I) and len(earlier)==1 and len(re.findall(duration,earlier[0],re.I))==1:
                earlier=[re.sub(duration,"",earlier[0],flags=re.I)]
            msg=[dict(role="user",content="Goal: "+"\\n".join(earlier)+"\\nLatest constraints: "+correction)]
    if task=="extract":
        turns,money=[dict(role="system",content=extract)]+msg,False
    else:
        turns,money=context(msg,mode,instruction,body.get("detail") is True)
    ids=prompt(tok,turns)
    if len(ids)+limit>4096 or stop():
        raise ValueError
    name=MODES[mode]
    model.set_adapter(name)
    model.eval()
    if model.active_adapter!=name:
        raise RuntimeError("Adapter selection failed")
    t=time.monotonic()
    out=model.generate(torch.tensor([ids]),attention_mask=torch.ones((1,len(ids)),dtype=torch.long),max_new_tokens=limit,do_sample=False,
                       stopping_criteria=StoppingCriteriaList([stop]),pad_token_id=tok.eos_token_id)
    tokens=out[0,len(ids):]
    answer=tok.decode(tokens,skip_special_tokens=True).strip()
    if task!="extract" and rejected(answer,money):
        # Discard a generic invitation when it trails a useful answer.
        from coach import OFFER
        match=OFFER.search(answer)
        if match and match.start()>100:
            answer=answer[:match.start()].strip()
        if rejected(answer,money) and not stop():
            turns[-1]=dict(role="user",content=turns[-1]["content"]+"\nStart with an action verb. Give a concrete example, no promises or offers of assistance.")
            ids=prompt(tok,turns)
            if len(ids)+limit>4096: raise ValueError
            out=model.generate(torch.tensor([ids]),attention_mask=torch.ones((1,len(ids)),dtype=torch.long),max_new_tokens=limit,do_sample=False,stopping_criteria=StoppingCriteriaList([stop]),pad_token_id=tok.eos_token_id)
            tokens=out[0,len(ids):]
            answer=tok.decode(tokens,skip_special_tokens=True).strip()
        if rejected(answer,money): raise ValueError
    if not answer or risk.search(answer) or re.search(r"</?(think|tool|function)|<\|",answer):
        raise ValueError
    info=dict(mode=mode,adapter=name,sha=available[mode],loaded=True,revision=REV,
              tokens=len(tokens),seconds=round(time.monotonic()-t,3))
    print(json.dumps(info),flush=True)
    return dict(info,content=answer)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def send(self,status,payload=None):
        data=json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if not secrets.compare_digest(self.headers.get("Authorization",""),"Bearer "+TOKEN):
            return self.send(403)
        if self.path=="/health":
            return self.send(200,available)
        if self.path!="/generate":
            return self.send(404)
        if not slots.acquire(False):
            return self.send(429)
        try:
            self.connection.settimeout(10)
            size=int(self.headers.get("Content-Length",0))
            if not 0<size<=128000:
                raise ValueError
            body=json.loads(self.rfile.read(size))
            stop=Disconnected(self.connection,time.monotonic()+175)
            with lock:
                reply=generate(body,stop)
            self.send(200,reply)
        except FileNotFoundError:
            self.send(503)
        except (TypeError,ValueError,KeyError):
            self.send(422)
        except OSError:
            return
        except Exception as exc:
            print(type(exc).__name__,flush=True)
            self.send(500)
        finally:
            slots.release()

if __name__=="__main__":
    port=18796 if os.getenv("AVEN_RUN")=="portable" else 18794
    server=ThreadingHTTPServer(("127.0.0.1",port),Handler)
    print("Ready",list(available),round(time.monotonic()-started,2),flush=True)
    server.serve_forever()
