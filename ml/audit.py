from prepare import *
stats=Counter()
for batch in pq.ParquetFile(ROOT/FILES[0]).iter_batches(1024):
    for x in batch.to_pylist():
        if x['lang']!='en':continue
        stats[x['role'],x['review_result'],bool(x['labels']),bool(eligible(x))]+=1
        if x['role']=='prompter' and x['review_result'] and not BAD.search(x['text']) and re.search(r'\b(budget|debt|sav\w* money|personal financ\w*|expenses|savings|spending|sleep|workout|exercise)\b',x['text'],re.I):
            print(bool(eligible(x)),x['text'][:95].encode('ascii','replace'))
print(stats)
