from dataclasses import replace,FrozenInstanceError
import unittest
from fail_fast import *
P=Plan("1"*64,"2"*64,"3"*64,"4"*64,(Gate("syntax","a"*64),Gate("focused","b"*64,"offset",0),Gate("full","c"*64)))
def receipt(i, status="PASS", reason=None,witness=None, p=P):
    g=p.gates[i]
    return Receipt(p.plan_sha,p.candidate_sha,p.base_sha,p.manifest_sha,g.fixture_sha,g.gate_id,str(i+5)*64,status,reason,witness)
class Test(unittest.TestCase):
    def reject(self,*receipts,p=P):
        with self.assertRaises(Refused): evaluate(p,receipts)
    def test_pending(self):
        out=evaluate(P,())
        self.assertEqual(out.state,"PENDING"); self.assertEqual(out.next_gate,"syntax")
        self.assertEqual(tuple(g.status for g in out.gates),("NOT_RUN",)*3)
    def test_partial(self):
        out=evaluate(P,(receipt(0),))
        self.assertEqual(out.state,"PENDING"); self.assertEqual(out.next_gate,"focused")
    def test_all_pass_is_advisory(self):
        out=evaluate(P,tuple(receipt(i) for i in range(3)))
        self.assertEqual(out.state,"ALL_OBSERVED_PASS"); self.assertTrue(out.advisory_only)
        self.assertIsNone(out.next_gate); self.assertFalse(hasattr(out,"promotion"))
    def test_failure_witness(self):
        w=Witness("offset",0,1)
        out=evaluate(P,(receipt(0),receipt(1,"FAIL","assertion",w)))
        self.assertEqual(out.state,"REJECTED"); self.assertEqual(out.failure_witness,w)
        self.assertEqual(out.gates[2].status,"NOT_RUN"); self.assertIsNone(out.next_gate)
    def test_fail_no_witness(self):
        out=evaluate(P,(receipt(0,"FAIL","syntax"),))
        self.assertEqual(out.state,"REJECTED"); self.assertIsNone(out.failure_witness)
    def test_unknown(self):
        out=evaluate(P,(receipt(0,"UNKNOWN","timeout"),))
        self.assertEqual(out.state,"INCONCLUSIVE"); self.assertEqual(out.gates[1].status,"NOT_RUN")
        self.assertIsNone(out.next_gate)
    def test_post_stop(self):
        self.reject(receipt(0,"FAIL","syntax"),receipt(1))
        self.reject(receipt(0,"UNKNOWN","timeout"),receipt(1))
    def test_bad_order_duplicate(self):
        self.reject(receipt(1))
        self.reject(receipt(0),receipt(0))
        self.reject(receipt(0),receipt(2))
        self.reject(receipt(0),replace(receipt(1),evidence_sha=receipt(0).evidence_sha))
    def test_wrong_hashes(self):
        for field in ("plan_sha","candidate_sha","base_sha","manifest_sha","fixture_sha"):
            self.reject(replace(receipt(0),**{field:"9"*64}))
        self.reject(receipt(0),p=replace(P,run_sha="9"*64))
    def test_forged_witness(self):
        self.reject(receipt(0),receipt(1,"FAIL","assertion",Witness("wrong",0,1)))
        self.reject(receipt(0),receipt(1,"FAIL","assertion",Witness("offset",2,1)))
        self.reject(receipt(0,"FAIL","assertion",Witness("offset",0,1)))
        self.reject(receipt(0),receipt(1,"FAIL","assertion",Witness("offset",False,True)))
    def test_invalid_receipts(self):
        for args in (("PASS","timeout",None),("UNKNOWN","timeout",Witness("offset",0,1)),("NOT_RUN",None,None),("FAIL","untrusted text",None)):
            with self.assertRaises(Refused): receipt(0,*args)
    def test_invalid_plan(self):
        with self.assertRaises(Refused): replace(P,gates=())
        with self.assertRaises(Refused): replace(P,gates=(P.gates[0],P.gates[0]))
        with self.assertRaises(Refused): replace(P,gates=list(P.gates))
    def test_invalid_witness(self):
        for x,y in ((0,0),(0,False),(0,2**40),("raw","secret"),(1.0,2.0)):
            with self.assertRaises(Refused): Witness("offset",x,y)
    def test_immutable(self):
        with self.assertRaises(FrozenInstanceError): P.gates=()
        with self.assertRaises(FrozenInstanceError): P.gates[0].gate_id="other"
    def test_wrong_types(self):
        with self.assertRaises(Refused): evaluate(P,[receipt(0)])
        self.reject({"status":"PASS"})
if __name__=="__main__": unittest.main()
