"""Trusted developer-only fixture demo, no model access or project inputs.
Requires installed KiCad 10.0.8 pcbnew. Creates only a new owned fixture directory.
"""
import hashlib,json,difflib,sys,os
from pathlib import Path
import pcbnew as p
from semantic import encode,decode,export_scope,merge,rawsha,uid,snapshot,digest
def check(x,msg):
    if not x: raise RuntimeError(msg)
def xy(v):return int(v.x),int(v.y)
def refs(board):
    check(not list(board.GetTracks()) and not list(board.Zones()),'fixture only, no tracks/zones')
    out={}
    for fp in board.GetFootprints():
        check(not list(fp.Pads()) and not list(fp.GraphicalItems()),'fixture only, no pads/graphics')
        r=fp.Reference()
        check(r.IsVisible() and r.GetLayer()==p.F_SilkS and not fp.Value().IsVisible(),'fixture only, one visible front reference per footprint')
        key=uid(r.m_Uuid.AsString());check(key not in out,'duplicate UUID');out[key]=r
    check(len(out)==2,'fixture only, exact 2 text references')
    return out
def projection(board,native_raw):
    edges=list(board.GetDrawings());check(len(edges)==1 and edges[0].GetLayer()==p.Edge_Cuts and edges[0].GetShape()==p.SHAPE_T_RECT,'fixture rectangle only')
    e=edges[0];x,y=xy(e.GetStart());u,v=xy(e.GetEnd());outline=[min(x,u),min(y,v),max(x,u),max(y,v)]
    items=[]
    for k,r in sorted(refs(board).items()):
        x,y=xy(r.GetPosition());q=r.GetBoundingBox()
        items.append({'id':k,'kind':'footprint-reference-text','layer':'F.SilkS','fixed':r.IsLocked(),'x_nm':x,'y_nm':y,'extent_nm':[int(q.GetX())-x,int(q.GetY())-y,int(q.GetRight())-x,int(q.GetBottom())-y]})
    s={'version':'silk-snapshot-v1','native_sha':rawsha(native_raw),'rules_sha':digest({'fixture':'two-reference-no-pad','version':1,'clearance_nm':200000}),'outline':outline,'clearance_nm':200000,'objects':items,'obstacles':[]}
    snapshot(s);return s
def save(path,board):
    check(not path.exists(),'new output only');check(p.SaveBoard(str(path),board),'native save failed')
    return path.read_bytes()
def main(root):
    check(p.GetBuildVersion()=='10.0.8','unqualified KiCad version')
    root.mkdir(exist_ok=False)
    board=p.BOARD()
    edge=p.PCB_SHAPE(board);edge.SetShape(p.SHAPE_T_RECT);edge.SetLayer(p.Edge_Cuts);edge.SetStart(p.VECTOR2I(p.FromMM(0),p.FromMM(0)));edge.SetEnd(p.VECTOR2I(p.FromMM(40),p.FromMM(40)));edge.SetWidth(p.FromMM(.05));board.Add(edge)
    for i,(x,y) in enumerate([(10,10),(30,30)],1):
        fp=p.FOOTPRINT(board);fp.SetReference('R'+str(i));fp.SetValue('fixture');fp.SetPosition(p.VECTOR2I(p.FromMM(x),p.FromMM(y)))
        r=fp.Reference();r.SetLayer(p.F_SilkS);r.SetPosition(p.VECTOR2I(p.FromMM(x),p.FromMM(y-2)));r.SetTextSize(p.VECTOR2I(p.FromMM(1),p.FromMM(1)));r.SetTextThickness(p.FromMM(.15));fp.Value().SetVisible(False);board.Add(fp)
    base=root/'base.kicad_pcb';raw=save(base,board)
    board=p.LoadBoard(str(base));s=projection(board,raw);base_raw=encode(s)
    offers=[]
    for i,o in enumerate(s['objects'],1):
        from uuid import UUID
        rid=str(UUID(int=i));pkg=export_scope(base_raw,rid,[o['id']],['move-reference-text'],p.FromMM(3))
        e=decode(pkg['packet'])['edits'][0];response=encode({'version':'silk-moves-v1','request_id':rid,'packet_sha':pkg['packet_sha'],'moves':[{'id':o['id'],'before_sha':e['before_sha'],'x_nm':o['x_nm']+p.FromMM(1),'y_nm':o['y_nm']+p.FromMM(1)}]})
        offers.append({'scope':pkg['scope'],'packet':pkg['packet'],'response':response})
    result=merge(base_raw,offers);candidate=decode(result['candidate'])
    check(base.read_bytes()==raw,'source changed')
    # Only trusted parent applies validated reference positions to a separate in-memory clone.
    clone=p.LoadBoard(str(base));byid=refs(clone)
    before={o['id']:o for o in s['objects']}
    for o in candidate['objects']:
        old=before[o['id']]
        if o['id'] in result['writes']:
            check(xy(byid[o['id']].GetPosition())==(old['x_nm'],old['y_nm']),'source drift')
            byid[o['id']].SetPosition(p.VECTOR2I(o['x_nm'],o['y_nm']))
    out=root/'candidate.kicad_pcb';newraw=save(out,clone)
    # Reload and independently rebuild projection from native output.
    verify=p.LoadBoard(str(out));actual=projection(verify,newraw);actual['native_sha']=s['native_sha']
    check(actual==candidate,'native projection differs')
    # Exact reverse-position restoration must byte match original, not just graph.
    byid=refs(verify)
    for o in s['objects']:byid[o['id']].SetPosition(p.VECTOR2I(o['x_nm'],o['y_nm']))
    reverted=save(root/'reverted.kicad_pcb',verify)
    check(raw==reverted,'reverse native change was not byte-exact; no qualification')
    check(base.read_bytes()==raw,'original changed')
    receipt={'status':'native-fixture-only-not-DRC-or-electrical-signoff','engine':p.GetBuildVersion(),'base_sha':rawsha(raw),'candidate_sha':rawsha(newraw),'reverted_sha':rawsha(reverted),'projection_sha':result['candidate_sha'],'writes':result['writes'],'leaf_count':result['leaf_count'],'packet_sizes':[len(o['packet']) for o in offers],'native_projection_exact':True,'reverse_bytes_exact':True}
    (root/'receipt.json').write_bytes(encode(receipt));(root/'base-projection.json').write_bytes(base_raw);(root/'candidate-projection.json').write_bytes(result['candidate'])
    for i,o in enumerate(offers): (root/f'packet-{i+1}.json').write_bytes(o['packet']);(root/f'response-{i+1}.json').write_bytes(o['response'])
    print(json.dumps(receipt,indent=2))
if __name__=='__main__':
    # Fixed new local child; no arbitrary caller/model paths.
    main(Path(__file__).resolve().parent/'native-demo')
