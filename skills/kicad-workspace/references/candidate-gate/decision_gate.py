# SPDX-License-Identifier: MIT
"""Advisory PCB candidate gate. No design operations, I/O, or approval authority."""
from __future__ import annotations
import hashlib
import json
import re

CATEGORIES = ("connectivity", "erc", "drc", "parity", "protected_geometry", "rf",
              "signal_integrity", "current", "thermal", "mechanical", "manufacturability", "routing_efficiency")
CORE = frozenset(CATEGORIES[:5])
NATIVE = frozenset(("erc", "drc", "parity"))
MAX_REQUIREMENTS = 64
MAX_FINDINGS = 4096

class Invalid(ValueError):
    pass

def _fail(reason):
    raise Invalid(reason)

def _obj(v, keys):
    if type(v) is not dict or any(type(k) is not str for k in v) or set(v) != set(keys.split()):
        _fail("schema")
    return v

def _array(v, cap):
    if type(v) is not list or len(v) > cap:
        _fail("array")
    return v

def _enum(v, choices):
    if type(v) is not str or v not in choices:
        _fail("enum")
    return v

def _sha(v):
    if type(v) is not str or not re.fullmatch(r"[0-9a-f]{64}", v):
        _fail("digest")
    return v

def _id(v):
    if type(v) is not str or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", v):
        _fail("id")
    return v

def _summary(v):
    if type(v) is not str or not 1 <= len(v) <= 320 or not v.strip() or not v.isprintable():
        _fail("summary")
    return v

def _num(v):
    if type(v) is not int or abs(v) > 10**12:
        _fail("metric")
    return v

def digest(v):
    # Only call after structural validation; the public caller supplies JSON data.
    return hashlib.sha256(json.dumps(v, sort_keys=True, separators=(",", ":"),
                                    ensure_ascii=True, allow_nan=False).encode()).hexdigest()

def validate_contract(contract):
    c = _obj(contract, "version project_id baseline_sha applicability requirements")
    _enum(c["version"], ("pcb-gate-v1",))
    _id(c["project_id"]); _sha(c["baseline_sha"])
    app = c["applicability"]
    _obj(app, " ".join(CATEGORIES))
    for category in CATEGORIES:
        a = _obj(app[category], "state provenance_sha")
        _enum(a["state"], ("hard", "soft", "not_applicable")); _sha(a["provenance_sha"])
        if category in CORE and a["state"] == "soft":
            _fail("core_not_soft")
    reqs = {}
    for r in _array(c["requirements"], MAX_REQUIREMENTS):
        _obj(r, "id category mode provenance_sha method objective unit")
        rid = _id(r["id"]); cat = _enum(r["category"], CATEGORIES)
        mode = _enum(r["mode"], ("hard_pass", "hard_no_new", "soft_metric"))
        _sha(r["provenance_sha"])
        method = _enum(r["method"], ("native", "structural", "engineering", "heuristic"))
        if rid in reqs or app[cat]["state"] == "not_applicable":
            _fail("requirement_conflict")
        if mode == "soft_metric":
            _enum(r["objective"], ("min", "max")); _id(r["unit"])
            if cat in CORE:
                _fail("core_not_soft")
        elif r["objective"] is not None or r["unit"] is not None or app[cat]["state"] != "hard":
            _fail("requirement_conflict")
        if cat == "routing_efficiency" and mode != "soft_metric":
            _fail("routing_efficiency_not_hard")
        if mode != "soft_metric":
            allowed = (("native",) if cat in NATIVE else
                       ("structural",) if cat == "protected_geometry" else
                       ("native", "structural") if cat == "connectivity" else
                       ("structural", "engineering") if cat in ("mechanical", "manufacturability") else
                       ("engineering",))
            if method not in allowed:
                _fail("insufficient_contract_method")
        if mode == "hard_no_new" and cat not in NATIVE:
            _fail("non_native_delta")
        reqs[rid] = r
    if not reqs:
        _fail("empty_requirements")
    for cat in CATEGORIES:
        rs = [r for r in reqs.values() if r["category"] == cat]
        state = app[cat]["state"]
        if (state == "hard" and not any(r["mode"].startswith("hard_") for r in rs)) or (state == "soft" and not rs):
            _fail("missing_applicable_requirement")
    if not any(r["mode"].startswith("hard_") for r in reqs.values()):
        _fail("no_hard_checks")
    return reqs, digest(c)

def _finding_set(xs):
    # Stable report-derived diagnostic identity, never count-only comparison.
    seq = _array(xs, MAX_FINDINGS)
    values = {_sha(x) for x in seq}
    if len(values) != len(seq):
        _fail("duplicate_diagnostic")
    return values

def _evidence(candidate, reqs, contract_sha, baseline_sha, current_candidate_sha):
    c = _obj(candidate, "contract_sha baseline_sha candidate_sha implementer_id evidence")
    if (_sha(c["contract_sha"]) != contract_sha or _sha(c["baseline_sha"]) != baseline_sha or
        _sha(c["candidate_sha"]) != _sha(current_candidate_sha)):
        _fail("stale_snapshot")
    if current_candidate_sha == baseline_sha:
        _fail("identical_candidate")
    implementer = _id(c["implementer_id"])
    seen, blocking, metrics, native_delta = set(), [], {}, {}
    for e in _array(c["evidence"], MAX_REQUIREMENTS):
        _obj(e, "requirement_id provenance_sha method evidence_sha status baseline_value candidate_value baseline_findings candidate_findings complete")
        rid = _id(e["requirement_id"])
        if rid in seen or rid not in reqs: _fail("evidence_conflict")
        seen.add(rid); r = reqs[rid]; cat = r["category"]
        if _sha(e["provenance_sha"]) != r["provenance_sha"]: _fail("wrong_requirement_provenance")
        _sha(e["evidence_sha"])
        method = _enum(e["method"], ("native", "structural", "engineering", "heuristic"))
        status = _enum(e["status"], ("pass", "fail", "unknown", "observed"))
        if method != r["method"]: _fail("wrong_evidence_method")
        if type(e["complete"]) is not bool: _fail("evidence_complete")
        if r["mode"] == "soft_metric":
            if e["baseline_findings"] is not None or e["candidate_findings"] is not None:
                _fail("metric_has_diagnostics")
            if status == "unknown":
                if e["baseline_value"] is not None or e["candidate_value"] is not None: _fail("unknown_metric_value")
                metrics[rid] = None
            elif status == "observed" and e["complete"]:
                metrics[rid] = {"baseline": _num(e["baseline_value"]), "candidate": _num(e["candidate_value"]),
                                "objective": r["objective"], "unit": r["unit"], "method": method}
            else: _fail("metric_status")
            continue
        if e["baseline_value"] is not None or e["candidate_value"] is not None or status == "observed":
            _fail("hard_metric_confusion")
        if not e["complete"] or status != "pass":
            blocking.append((rid, "hard_evidence_not_demonstrated"))
        if cat in NATIVE:
            if e["baseline_findings"] is None or e["candidate_findings"] is None:
                blocking.append((rid, "native_diagnostics_unknown"))
            else:
                base = _finding_set(e["baseline_findings"]); cand = _finding_set(e["candidate_findings"])
                added = cand - base; removed = base - cand
                native_delta[rid] = {"baseline_count": len(base), "candidate_count": len(cand),
                                     "added_count": len(added), "removed_count": len(removed)}
                if added: blocking.append((rid, "new_native_diagnostics"))
                if r["mode"] == "hard_pass" and cand: blocking.append((rid, "native_hard_pass_has_findings"))
        elif e["baseline_findings"] is not None or e["candidate_findings"] is not None:
            _fail("unexpected_diagnostics")
    if seen != set(reqs):
        _fail("missing_evidence")
    return implementer, blocking, metrics, native_delta, digest(c)

def assess(contract, candidate, independent_review, *, current_baseline_sha, current_candidate_sha):
    """Return advisory result only, using trusted, externally authenticated observations."""
    reqs, cs = validate_contract(contract)
    if _sha(current_baseline_sha) != contract["baseline_sha"]: _fail("stale_baseline")
    impl, blockers, metrics, delta, evidence_sha = _evidence(candidate, reqs, cs, current_baseline_sha, current_candidate_sha)
    # No candidate can carry its own reviewer authority. Identity separation and
    # evidence digest are schema gates; adapter must authenticate reviewer/observations.
    if independent_review is None:
        blockers.append(("review", "missing_independent_review"))
        tradeoff = None
    else:
        r = _obj(independent_review, "reviewer_id evidence_sha reviewed_requirements disposition benefits costs remaining")
        if _id(r["reviewer_id"]) == impl or _sha(r["evidence_sha"]) != evidence_sha:
            _fail("review_identity_or_binding")
        reviewed = [_id(rid) for rid in _array(r["reviewed_requirements"], MAX_REQUIREMENTS)]
        if len(reviewed) != len(set(reviewed)) or set(reviewed) != set(reqs):
            _fail("review_incomplete")
        disposition = _enum(r["disposition"], ("candidate_for_review", "reject", "unknown"))
        tradeoff = {k: _summary(r[k]) for k in ("benefits", "costs", "remaining")}
        if disposition != "candidate_for_review": blockers.append(("review", "independent_review_not_positive"))
    return {"status": "BLOCKED" if blockers else "CANDIDATE_FOR_FURTHER_REVIEW",
            "contract_sha": cs, "baseline_sha": current_baseline_sha, "candidate_sha": current_candidate_sha,
            "evidence_sha": evidence_sha, "blockers": blockers, "native_deltas": delta,
            "soft_metrics": metrics, "tradeoff": tradeoff,
            "fabrication_approved": False, "universal_optimum_claimed": False}

def compare(contract, candidate_a, review_a, candidate_b, review_b, *, current_baseline_sha, current_a_sha, current_b_sha):
    """Compare two independently reviewed alternatives, without choosing a winner."""
    if current_a_sha == current_b_sha: _fail("same_alternative")
    a = assess(contract, candidate_a, review_a, current_baseline_sha=current_baseline_sha, current_candidate_sha=current_a_sha)
    b = assess(contract, candidate_b, review_b, current_baseline_sha=current_baseline_sha, current_candidate_sha=current_b_sha)
    if any(x["status"] != "CANDIDATE_FOR_FURTHER_REVIEW" for x in (a, b)):
        return {"status": "NOT_COMPARABLE", "a": a, "b": b, "winner": None}
    # Same baseline hash is necessary, but conflicting baseline diagnostic inventories
    # also prevent a meaningful comparison. Do not compare only total counts.
    def baseline_findings(candidate):
        return {e["requirement_id"]: sorted(e["baseline_findings"])
                for e in candidate["evidence"] if e["baseline_findings"] is not None}
    if baseline_findings(candidate_a) != baseline_findings(candidate_b):
        _fail("inconsistent_native_baseline")
    comparisons = {}
    for rid, av in a["soft_metrics"].items():
        bv = b["soft_metrics"][rid]
        if av is None or bv is None:
            comparisons[rid] = "unknown"
        elif av["baseline"] != bv["baseline"] or av["method"] != bv["method"]:
            _fail("inconsistent_metric_baseline_or_method")
        else:
            comparisons[rid] = {"unit": av["unit"], "objective": av["objective"], "a": av["candidate"],
                                "b": bv["candidate"], "method": av["method"], "advisory_only": True}
    return {"status": "TRADEOFFS_FOR_REVIEW", "a": a, "b": b, "comparisons": comparisons, "winner": None}
