# SPDX-License-Identifier: MIT
import copy
import unittest
from decision_gate import assess, compare, digest, Invalid, CATEGORIES

A="a"*64; B="b"*64; C="c"*64; P="d"*64; E="e"*64; F="f"*64; G="1"*64

def req(rid,cat,mode,method,obj=None,unit=None):
    return dict(id=rid,category=cat,mode=mode,provenance_sha=P,method=method,objective=obj,unit=unit)

def contract():
    app={cat:dict(state="not_applicable",provenance_sha=P) for cat in CATEGORIES}
    for cat in ("connectivity","erc","drc","parity","protected_geometry","current"):
        app[cat]["state"]="hard"
    app["routing_efficiency"]["state"]="soft"
    return dict(version="pcb-gate-v1",project_id="led_board",baseline_sha=A,applicability=app,
                requirements=[req("connect","connectivity","hard_pass","structural"),
                  req("erc","erc","hard_pass","native"), req("drc","drc","hard_no_new","native"),
                  req("parity","parity","hard_pass","native"),req("protect","protected_geometry","hard_pass","structural"),
                  req("power","current","hard_pass","engineering"),
                  req("length","routing_efficiency","soft_metric","heuristic","min","um")])

def candidate(c,sha=B):
    rows=[]
    for r in c["requirements"]:
        native=r["category"] in ("erc","drc","parity")
        soft=r["mode"]=="soft_metric"
        rows.append(dict(requirement_id=r["id"],provenance_sha=P,method=r["method"],evidence_sha=E,
                         status="observed" if soft else "pass",baseline_value=100 if soft else None,
                         candidate_value=80 if soft else None,baseline_findings=[F] if r["id"]=="drc" else [] if native else None,
                         candidate_findings=[F] if r["id"]=="drc" else [] if native else None,complete=True))
    return dict(contract_sha=digest(c),baseline_sha=A,candidate_sha=sha,implementer_id="worker",evidence=rows)

def review(x,disposition="candidate_for_review"):
    return dict(reviewer_id="independent_reviewer",evidence_sha=digest(x),reviewed_requirements=[e["requirement_id"] for e in x["evidence"]],disposition=disposition,
                benefits="One scoped improvement observed",costs="Existing unrelated native finding remains",remaining="Independent engineering review remains required")

def evaluate(c,x,r=None,baseline=A,sha=B):
    return assess(c,x,r,current_baseline_sha=baseline,current_candidate_sha=sha)

def row(x,rid): return next(e for e in x["evidence"] if e["requirement_id"]==rid)

class GateTests(unittest.TestCase):
    def setUp(self): self.c=contract(); self.x=candidate(self.c)
    def test_valid_low_risk_no_fabrication_claim(self):
        result=evaluate(self.c,self.x,review(self.x)); self.assertEqual(result["status"],"CANDIDATE_FOR_FURTHER_REVIEW")
        self.assertFalse(result["fabrication_approved"]); self.assertFalse(result["universal_optimum_claimed"])
        self.assertEqual(result["native_deltas"]["drc"]["candidate_count"],1)
    def test_shorter_but_new_violation_same_count(self):
        row(self.x,"length")["candidate_value"]=1; row(self.x,"drc")["candidate_findings"]=[G]
        result=evaluate(self.c,self.x,review(self.x)); self.assertEqual(result["status"],"BLOCKED")
        self.assertIn(("drc","new_native_diagnostics"),result["blockers"])
    def test_shorter_but_current_failure(self):
        row(self.x,"length")["candidate_value"]=1; row(self.x,"power")["status"]="fail"
        self.assertEqual(evaluate(self.c,self.x,review(self.x))["status"],"BLOCKED")
    def test_unknown_hard(self):
        row(self.x,"power")["status"]="unknown"; self.assertEqual(evaluate(self.c,self.x,review(self.x))["status"],"BLOCKED")
    def test_unknown_native_inventory(self):
        row(self.x,"drc")["candidate_findings"]=None; self.assertEqual(evaluate(self.c,self.x,review(self.x))["status"],"BLOCKED")
    def test_pass_claim_against_nonempty_native(self):
        row(self.x,"erc")["baseline_findings"]=[F]; row(self.x,"erc")["candidate_findings"]=[F]
        self.assertIn(("erc","native_hard_pass_has_findings"),evaluate(self.c,self.x,review(self.x))["blockers"])
    def test_stale_snapshot_and_baseline(self):
        for args in ({"sha":C},{"baseline":C}):
            with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x),**args)
    def test_missing_and_self_review(self):
        self.assertEqual(evaluate(self.c,self.x)["status"],"BLOCKED")
        r=review(self.x); r["reviewer_id"]="worker"
        with self.assertRaises(Invalid):evaluate(self.c,self.x,r)
    def test_reviewer_cannot_skip_or_duplicate_requirement(self):
        r=review(self.x);r["reviewed_requirements"].pop()
        with self.assertRaises(Invalid):evaluate(self.c,self.x,r)
        r=review(self.x);r["reviewed_requirements"].append(r["reviewed_requirements"][0])
        with self.assertRaises(Invalid):evaluate(self.c,self.x,r)
    def test_review_replay_wrong_evidence_and_unknown(self):
        r=review(self.x); row(self.x,"length")["candidate_value"]=81
        with self.assertRaises(Invalid):evaluate(self.c,self.x,r)
        self.assertEqual(evaluate(self.c,self.x,review(self.x,"unknown"))["status"],"BLOCKED")
    def test_heuristic_not_hard_evidence(self):
        row(self.x,"power")["method"]="heuristic"
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
        self.c["requirements"][5]["method"]="native"; self.x=candidate(self.c)
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
    def test_required_categories_explicit(self):
        del self.c["applicability"]["rf"]
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
        self.c=contract(); self.c["applicability"]["signal_integrity"]["state"]="hard"; self.x=candidate(self.c)
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
    def test_routing_efficiency_does_not_become_hard_or_universal(self):
        self.c["applicability"]["routing_efficiency"]["state"]="hard"
        self.c["requirements"][-1].update(mode="hard_pass",method="engineering",objective=None,unit=None)
        self.x=candidate(self.c)
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
    def test_core_not_soft_and_no_requirements(self):
        self.c["applicability"]["connectivity"]["state"]="soft"; self.x=candidate(self.c)
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
        self.c=contract(); self.c["requirements"]=[]; self.x=candidate(self.c)
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
    def test_evidence_missing_duplicate_conflict(self):
        for change in (lambda x:x["evidence"].pop(),lambda x:x["evidence"].append(copy.deepcopy(x["evidence"][0])),lambda x:row(x,"power").update(provenance_sha=G)):
            x=copy.deepcopy(self.x);change(x)
            with self.assertRaises(Invalid):evaluate(self.c,x,review(x))
    def test_soft_unknown_is_not_fabricated(self):
        row(self.x,"length").update(status="unknown",baseline_value=None,candidate_value=None,complete=False)
        result=evaluate(self.c,self.x,review(self.x));self.assertIsNone(result["soft_metrics"]["length"])
        self.assertEqual(result["status"],"CANDIDATE_FOR_FURTHER_REVIEW")
    def test_nonfinite_bool_and_duplicate_findings(self):
        for value in (True,1.5,float("inf")):
            x=copy.deepcopy(self.x);row(x,"length")["candidate_value"]=value
            with self.assertRaises((Invalid,ValueError)):evaluate(self.c,x,None)
        row(self.x,"drc")["baseline_findings"]=[F,F]
        with self.assertRaises(Invalid):evaluate(self.c,self.x,review(self.x))
    def test_compare_valid_only_and_no_winner(self):
        y=candidate(self.c,C);row(y,"length")["candidate_value"]=70
        result=compare(self.c,self.x,review(self.x),y,review(y),current_baseline_sha=A,current_a_sha=B,current_b_sha=C)
        self.assertEqual(result["status"],"TRADEOFFS_FOR_REVIEW");self.assertIsNone(result["winner"])
        self.assertTrue(result["comparisons"]["length"]["advisory_only"])
        row(y,"power")["status"]="unknown"
        self.assertEqual(compare(self.c,self.x,review(self.x),y,review(y),current_baseline_sha=A,current_a_sha=B,current_b_sha=C)["status"],"NOT_COMPARABLE")
    def test_compare_conflicting_baseline_and_scope(self):
        y=candidate(self.c,C);row(y,"length")["baseline_value"]=99
        with self.assertRaises(Invalid):compare(self.c,self.x,review(self.x),y,review(y),current_baseline_sha=A,current_a_sha=B,current_b_sha=C)
        y=candidate(self.c,C);row(y,"drc")["baseline_findings"]=[G];row(y,"drc")["candidate_findings"]=[G]
        with self.assertRaises(Invalid):compare(self.c,self.x,review(self.x),y,review(y),current_baseline_sha=A,current_a_sha=B,current_b_sha=C)
        y=candidate(self.c,C);y["contract_sha"]=G
        with self.assertRaises(Invalid):compare(self.c,self.x,review(self.x),y,review(y),current_baseline_sha=A,current_a_sha=B,current_b_sha=C)

if __name__ == '__main__': unittest.main()
