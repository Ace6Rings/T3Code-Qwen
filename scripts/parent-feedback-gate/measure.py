"""Deterministic byte comparison on original synthetic reports; not tokenizer/TPS."""
import json
from feedback import compact,sarif,expand,enc,dec
from fixtures import row,log
def main():
    cases={'one':[row()],'four':[row(),row(line=11),row(),row(level='warning',message='Unreachable branch.')],'twenty_distinct':[row(line=n) for n in range(1,21)],'twenty_repeated':[row(line=i%4+1) for i in range(20)]}
    out=[]
    for name,rows in cases.items():
        a=log(rows,pretty=True);b=log(rows,pretty=False);c=enc(compact(a,['src/core.c','src/app.c'])['packet'])
        assert expand(dec(c))==sarif(a)['rows']==sarif(b)['rows']
        out.append({'case':name,'records':len(rows),'verbose_bytes':len(a),'minified_bytes':len(b),'compacted_bytes':len(c),'reduction_vs_verbose_percent':round(100*(1-len(c)/len(a)),1),'reduction_vs_minified_percent':round(100*(1-len(c)/len(b)),1),'exact_semantic_rows_equal':True})
    return {'kind':'synthetic-byte-size-not-token-speed','cases':out}
if __name__=='__main__':print(json.dumps(main(),sort_keys=True,indent=2))
