"""Narrow CLINC150 auxiliary baseline. Never generates answers or changes modes."""
import hashlib, json, os, re, unicodedata
from pathlib import Path
from collections import Counter
for k in ("OMP_NUM_THREADS","MKL_NUM_THREADS","OPENBLAS_NUM_THREADS"):
    os.environ[k]="2"
import numpy as np
import requests, sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report,confusion_matrix

root=Path(__file__).resolve().parent/"private"
rev="828f8093932c8fe6ca7936c3d2e52903b1c523de"
groups=dict(general="greeting thank_you definition spelling",
            lifePlanning="calendar calendar_update meeting_schedule schedule_meeting",
            financiality="spending_history bill_due min_payment bill_balance",
            wellness="meal_suggestion recipe nutrition_info ingredients_list")
mapping={i:k for k,v in groups.items() for i in v.split()}
def get(file):
    url=f"https://raw.githubusercontent.com/clinc/oos-eval/{rev}/{file}"
    response=requests.get(url,timeout=30)
    response.raise_for_status()
    return response.content

def key(s):
    return " ".join(re.findall(r"\w+",unicodedata.normalize("NFKC",s).casefold()))

def run():
    root.mkdir(exist_ok=True)
    assert b"Attribution 3.0" in get("LICENSE")
    data=get("data/data_full.json")
    corpus=json.loads(data)
    used=set()
    for line in (root/"pairs.jsonl").read_text().splitlines():
        used.update(key(m["content"]) for m in json.loads(line)["messages"])
    splits={}
    for split,n in [("train",1600),("val",320),("test",480)]:
        rows=[(t,mapping[i]) for t,i in corpus[split] if i in mapping]
        assert len(rows)==n
        selected=[]
        for text,label in rows:
            if key(text) not in used:
                used.add(key(text))
                selected.append((text,label))
        print(split,n,len(selected),Counter(y for _,y in selected))
        splits[split]=list(zip(*selected))
    x,y=splits["train"]
    vector=TfidfVectorizer(ngram_range=(1,2),norm="l2")
    clf=LogisticRegression(C=1,solver="lbfgs",class_weight="balanced",max_iter=1000,random_state=495)
    clf.fit(vector.fit_transform(x),y)
    artifact=dict(revision=rev,sha=hashlib.sha256(data).hexdigest(),version=sklearn.__version__,
                  labels=clf.classes_.tolist(),features=vector.get_feature_names_out().tolist(),
                  coefficients=clf.coef_.tolist(),intercept=clf.intercept_.tolist(),idf=vector.idf_.tolist(),
                  iterations=clf.n_iter_.tolist(),mapping=mapping,seed=495)
    path=root/"router.json"
    path.write_text(json.dumps(artifact))
    saved=json.loads(path.read_text())
    restored=TfidfVectorizer(ngram_range=(1,2),vocabulary={v:i for i,v in enumerate(saved["features"])})
    restored.idf_=np.array(saved["idf"])
    results={}
    for split in ("val","test"):
        texts,labels=splits[split]
        raw=restored.transform(texts)@np.array(saved["coefficients"]).T+saved["intercept"]
        pred=np.array(saved["labels"])[raw.argmax(axis=1)]
        assert np.array_equal(pred,clf.predict(vector.transform(texts)))
        prob=np.exp(raw-raw.max(axis=1,keepdims=True))
        prob/=prob.sum(axis=1,keepdims=True)
        ordered=np.sort(prob,axis=1)
        accept=(ordered[:,-1]>=.45)&(ordered[:,-1]-ordered[:,-2]>=.1)
        keyword=["lifePlanning" if re.search("meeting|calendar|schedule",s,re.I) else "financiality" if re.search("bill|payment|spend|balance",s,re.I) else "wellness" if re.search("recipe|meal|ingredient|calorie",s,re.I) else "general" for s in texts]
        report={}
        for name,guess in [("majority",[Counter(y).most_common(1)[0][0]]*len(labels)),("keywords",keyword),("tfidf",pred),("selective",np.where(accept,pred,"abstain"))]:
            report[name]=classification_report(labels,guess,labels=saved["labels"],output_dict=True,zero_division=0)
            print(split,name,report[name]["macro avg"]["f1-score"])
        report["confusion"]=confusion_matrix(labels,pred,labels=saved["labels"]).tolist()
        report["accepted"]=int(accept.sum())
        report["total"]=len(labels)
        report["accepted_only"]=classification_report(np.asarray(labels)[accept],pred[accept],output_dict=True,zero_division=0)
        results[split]=report
    (root/"routing-report.json").write_text(json.dumps(results,indent=2))

if __name__=="__main__":
    run()
