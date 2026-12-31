import copy,json,unittest
from feedback import *
from fixtures import plan,candidate,loc,row,log,receipt,all_receipts,h
class Tests(unittest.TestCase):
    def setUp(self):self.p=plan();self.c=candidate(self.p)
    def status(self,rs,phase='final',expected='blocked-parent-review',p=None,c=None):
        x=evaluate(p or self.p,c or self.c,rs,phase,h(phase+'-run'));self.assertEqual(x['status'],expected);return x
    def test_dependency_closure(self):
        r=route(self.p,self.c);self.assertEqual(r['changed'],['src/core.c']);self.assertEqual(r['affected'],['src/app.c','src/core.c','tests/core.test']);self.assertNotIn('test-other',r['inner']);self.assertIn('test-other',r['final'])
    def test_unknown_graph_full(self):
        p=copy.deepcopy(self.p);p['graph_complete']=False;r=route(p,self.c);self.assertEqual(r['inner'],r['final'])
    def test_out_of_scope(self):
        c=dict(self.c,**{'tests/core.test':h('tampered')});self.status([],c=c)
    def test_added_deleted(self):
        c=dict(self.c,**{'evil.c':h(3)});self.status([],c=c);c=dict(self.c);c.pop('build.conf');self.status([],c=c)
    def test_case_alias(self):
        c=dict(self.c,**{'SRC/CORE.C':h(3)});self.status([],c=c)
    def test_empty_change(self):self.status([],c=self.p['base'])
    def test_full_success(self):self.status(all_receipts(self.p,self.c,'final'),expected='final-evidence-pass-not-promotion')
    def test_inner_not_final(self):
        rs=all_receipts(self.p,self.c,'inner');self.status(rs,'inner','inner-pass-not-final');self.status(rs)
    def test_required_gate_kind(self):
        p=copy.deepcopy(self.p);p['checks']=[x for x in p['checks'] if x['kind']!='build'];self.status([],p=p)
    def test_missing_receipt(self):self.status(all_receipts(self.p,self.c,'final')[:-1])
    def test_duplicate_receipt(self):
        rs=all_receipts(self.p,self.c,'final');self.status(rs+[rs[0]])
    def test_stale_receipt(self):
        for key in ('candidate_sha','plan_sha','runner_sha','tool_sha','config_sha','diagnostic_sha'):
            rs=all_receipts(self.p,self.c,'final');rs[0]['receipt'][key]='a'*64;self.status(rs)
    def test_skip_is_not_success(self):
        rs=all_receipts(self.p,self.c,'final');q=next(x for x in rs if x['receipt']['check_id']=='test-core');q['receipt']['tests'][0]['status']='skip';self.status(rs)
    def test_missing_test(self):
        rs=all_receipts(self.p,self.c,'final');q=next(x for x in rs if x['receipt']['check_id']=='test-core');q['receipt']['tests'].pop();self.status(rs)
    def test_incomplete_truncated_signal(self):
        for key,val in [('complete',False),('truncated',True),('signal','KILL')]:
            rs=all_receipts(self.p,self.c,'final');rs[0]['receipt'][key]=val;self.status(rs)
    def test_nonzero_no_diagnostics(self):
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='compile');rs[i]=receipt(self.p,self.c,'compile',exit_code=1);self.status(rs)
    def test_compile_error_zero_exit(self):
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='compile');rs[i]=receipt(self.p,self.c,'compile',raw=log([row()]));x=self.status(rs,expected='repair-needed');self.assertEqual(x['worker_packets'],[]);self.assertTrue(x['private_feedback']['packets'])
    def test_compaction_equivalence(self):
        rs=[row(),row(line=11),row(),row(level='warning',message='Unreachable branch.')]
        raw=log(rs);c=compact(raw,self.p['read'])
        self.assertEqual(expand(c['packet']),sarif(raw)['rows']);self.assertEqual(c['packet']['groups'][0][1],[0,2])
        self.assertLess(len(enc(c['packet'])),len(raw))
    def test_outside_scope(self):
        r=row(path='src/unrelated.c');c=compact(log([r]),self.p['read']);self.assertEqual(c['packet']['outside_count'],1);self.assertEqual(c['packet']['groups'],[])
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='compile');rs[i]=receipt(self.p,self.c,'compile',raw=log([r]));x=self.status(rs);self.assertEqual(x['worker_packets'],[])
    def test_related_outside_scope(self):
        r=row();r['relatedLocations']=[loc('src/unrelated.c',1)];self.assertEqual(compact(log([r]),self.p['read'])['outside_ordinals'],[0])
    def test_unknown_sarif_feature(self):
        for key,val in [('fixes',[]),('codeFlows',[]),('suppressions',[]),('stacks',[])]:
            r=row();r[key]=val
            with self.assertRaises(ValueError):sarif(log([r]))
    def test_missing_severity(self):
        r=row();r.pop('level')
        with self.assertRaises(ValueError):sarif(log([r]))
    def test_invalid_path(self):
        for name in ('/etc/passwd','../secret','C:\\secret','file:///secret','src/./x.c'):
            with self.assertRaises(ValueError):sarif(log([row(path=name)]))
    def test_bad_encoding(self):
        for raw in (b'\xff',b'X'*(MAX_BYTES+1),b'{"version":"2.1.0","version":"2.1.0","runs":[]}',b'{"x":NaN}'):
            with self.assertRaises(ValueError):sarif(raw)
    def test_region_bool(self):
        r=row();r['locations'][0]['physicalLocation']['region']['startLine']=True
        with self.assertRaises(ValueError):sarif(log([r]))
    def test_unavailable_output(self):
        rs=all_receipts(self.p,self.c,'final');rs[0]['sarif_raw']=b'compiler console text';rs[0]['receipt']['diagnostic_sha']=sha(rs[0]['sarif_raw']);self.status(rs)
    def test_exposure_approval(self):
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='compile');rs[i]=receipt(self.p,self.c,'compile',raw=log([row(message='Data includes /private/path; parent must review.')]))
        x=self.status(rs,expected='repair-needed');self.assertEqual(x['worker_packets'],[]);self.assertTrue(x['feedback_approval_sha'])
        y=evaluate(self.p,self.c,rs,'final',h('final-run'),approved_feedback_sha=x['feedback_approval_sha']);self.assertTrue(y['worker_packets']);self.assertEqual(y['worker_packets'],x['private_feedback']['packets'])
        self.assertEqual(evaluate(self.p,self.c,rs,'final',h('final-run'),approved_feedback_sha='0'*64)['status'],'blocked-parent-review')
    def test_aggregate_raw_cap(self):
        from unittest.mock import patch
        rs=all_receipts(self.p,self.c,'final')
        with patch('feedback.MAX_AGGREGATE_RAW',1):self.status(rs)
    def test_aggregate_feedback_cap(self):
        from unittest.mock import patch
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='compile');rs[i]=receipt(self.p,self.c,'compile',raw=log([row()]))
        with patch('feedback.MAX_FEEDBACK',1):self.status(rs)
    def test_no_oracle_test_expected_values(self):
        rs=all_receipts(self.p,self.c,'final');i=next(i for i,x in enumerate(rs) if x['receipt']['check_id']=='test-core');rs[i]=receipt(self.p,self.c,'test-core',tests=[{'id':'core-basic','status':'fail'},{'id':'core-boundary','status':'pass'}]);x=self.status(rs,expected='repair-needed');self.assertTrue(any(v['failed_test_ids']==['core-basic'] for v in x['private_feedback']['packets']));self.assertEqual(x['worker_packets'],[])
    def test_phase_swap_even_for_full_inner_roster(self):
        p=copy.deepcopy(self.p);p['graph_complete']=False
        rs=all_receipts(p,self.c,'inner')
        self.status(rs,p=p)
    def test_prior_run_replay(self):
        rs=all_receipts(self.p,self.c,'final')
        x=evaluate(self.p,self.c,rs,'final',h('fresh-final-run'))
        self.assertEqual(x['status'],'blocked-parent-review')
    def test_passed_check_diagnostics_not_disclosed(self):
        rs=all_receipts(self.p,self.c,'final')
        for i,pair in enumerate(rs):
            if pair['receipt']['check_id']=='compile':rs[i]=receipt(self.p,self.c,'compile',raw=log([row()]))
            if pair['receipt']['check_id']=='lint':rs[i]=receipt(self.p,self.c,'lint',raw=log([row(level='warning',message='Other irrelevant output')]))
        x=self.status(rs,expected='repair-needed')
        self.assertEqual([p['check_id'] for p in x['private_feedback']['packets']],['compile'])
if __name__=='__main__':unittest.main()
