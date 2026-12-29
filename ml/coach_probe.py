"""Generate locally on regression scenarios. No target replies or training inputs."""
import os, sys, json, time
os.environ["AVEN_WORKER_TOKEN"]=os.urandom(32).hex()
from worker import generate, ROOT, available
cases=json.loads((ROOT/"scenarios.json").read_text())
for case in cases:
    messages=[]
    for user in case["turns"]:
        messages.append(dict(role="user",content=user))
        try:
            result=generate(dict(mode=case["mode"],task="chat",messages=messages,limit=216),lambda *a,**kw:False)
            print(json.dumps(dict(case=case["id"],answer=result["content"])),flush=True)
            messages.append(dict(role="assistant",content=result["content"]))
        except ValueError:
            print(case["id"],"REJECTED",flush=True)
