"""Context preparation and output validation for local chat. No response templates."""
import re

OFFER=re.compile(r"\b(let me know if|would you like (me|some|more|to)|if you('d| would) like (help|guidance)|do you (want|need) (me|help|guidance)|happy to help if)\b",re.I)
MONEY=re.compile(r"\b(million\w*|billion\w*|earn\w*|revenue|profit\w*|income|wealth|rich|money|sales|financial\w*|make\s+\d+[km]?)\b|[$£€]",re.I)
BUSINESS=re.compile(r"\b(bus+i?n+e+s+\w*|start[- ]?up|entrepreneur\w*|customer\w*|freelanc\w*|side hustle|company|sell\w*)\b",re.I)
PROMISE=re.compile(r"\b(you (can|will|should be able to|could easily) (make|earn|reach|achieve|become|definitely)|you'll (make|earn|reach|achieve)|guarantee[ds]? (income|profit|success)|sure[- ]fire|easy money|risk[- ]free return|definitely achievable)\b",re.I)
GUIDANCE=re.compile(r"\b(guide|guidance|advice|help|plan|how|steps|where (do i|to) start|want to|need to)\b",re.I)

def normalize(text):
    # Limit corrections to unmistakable time expressions and business spelling.
    import difflib
    def fix(match):
        parts=match.group().lower().split()
        unit=difflib.get_close_matches(parts[-1],["years","weeks","months","days","hours","minutes"],n=1,cutoff=.75)
        return "couple of "+unit[0] if unit else match.group()
    text=re.sub(r"\b(?:couple|coupl|cople|cuple)(?: of)? [a-z]{4,8}\b",fix,text,flags=re.I)
    return re.sub(r"\b(?:busines|buisness|bussiness|busness)\b","business",text,flags=re.I)

def context(messages,mode,system,detail=False):
    users=[normalize(m["content"].strip()) for m in messages if m["role"]=="user"]
    latest=users[-1]
    current="\n".join(users[-4:])
    money=bool(MONEY.search(current))
    work=bool(BUSINESS.search(latest)) and (len(latest.split())<=4 or GUIDANCE.search(latest) or "start" in latest.lower())
    stuck=any(m["role"]=="assistant" and OFFER.search(m["content"]) for m in messages[-5:])
    instruction=system+" Respond directly to the user. Give a concrete next step instead of offering to help later. Never claim external actions. Under "+("165" if detail else "100")+" words."
    if money:
        instruction+=" Money targets are uncertain. No earnings promises, investment picks or invented facts."
    clean=[dict(role=m["role"],content=normalize(m["content"])) if m["role"]=="user" else m for m in messages]
    if mode=="default" and (work or stuck or money and GUIDANCE.search(current)):
        if work:
            instruction+=" You coach first-time founders. Use a specific low-cost service as an example. Include the actual words to say to a first customer. End with a question about the user's skills."
        elif money:
            instruction+=" Distinguish sales, profit and savings. Ask one question about the user's starting point."
        prior=" ".join(users[:-1][-3:])
        if work and len(latest.split())<=4:
            latest="I want to start "+latest+". How can I test demand this week with minimal spending?"
        if prior:
            latest="My earlier goal: "+prior+"\nMy request now: "+latest
        clean=[dict(role="user",content=latest)]
    return [dict(role="system",content=instruction)]+clean,money

def rejected(answer,money):
    return bool(OFFER.search(answer) or (money and PROMISE.search(answer)))
