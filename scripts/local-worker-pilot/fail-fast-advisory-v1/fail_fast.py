"""Advisory, pure gate-order evaluator. Never issues promotion or executes tests."""
from dataclasses import dataclass, asdict
from hashlib import sha256
import json
import re

MAX_GATES = 64
IDENT = re.compile(r"[a-z][a-z0-9_-]{0,47}")
HASH = re.compile(r"[0-9a-f]{64}")
UNKNOWN_REASONS = ("timeout","interrupted","runner-error","missing-evidence","output-limit")
FAIL_REASONS = ("assertion","syntax","scope","regression","compile")
class Refused(ValueError): pass

def require(ok):
    if not ok: raise Refused("invalid advisory gate input")
def ident(s):
    require(type(s) is str and IDENT.fullmatch(s) is not None)
def digest(s):
    require(type(s) is str and HASH.fullmatch(s) is not None)
def primitive(v):
    require(type(v) is bool or (type(v) is int and -(1<<31) <= v < (1<<31)))
def canonical_hash(value):
    return sha256(json.dumps(value,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()

@dataclass(frozen=True,slots=True)
class Gate:
    gate_id: str
    fixture_sha: str
    assertion_id: str | None = None
    expected: int | bool | None = None
    def __post_init__(self):
        ident(self.gate_id); digest(self.fixture_sha)
        if self.assertion_id is None: require(self.expected is None)
        else:
            ident(self.assertion_id); primitive(self.expected)

@dataclass(frozen=True,slots=True)
class Plan:
    run_sha: str
    candidate_sha: str
    base_sha: str
    manifest_sha: str
    gates: tuple[Gate,...]
    def __post_init__(self):
        for s in (self.run_sha,self.candidate_sha,self.base_sha,self.manifest_sha): digest(s)
        require(type(self.gates) is tuple and 1 <= len(self.gates) <= MAX_GATES)
        for gate in self.gates:
            require(type(gate) is Gate); gate.__post_init__()
        require(len({g.gate_id for g in self.gates})==len(self.gates))
    @property
    def plan_sha(self):
        self.__post_init__()
        return canonical_hash({"schema":"advisory-gate-order-v1",**asdict(self)})

@dataclass(frozen=True,slots=True)
class Witness:
    assertion_id: str
    expected: int | bool
    actual: int | bool
    def __post_init__(self):
        ident(self.assertion_id); primitive(self.expected); primitive(self.actual)
        require(type(self.expected) is type(self.actual) and self.expected != self.actual)

@dataclass(frozen=True,slots=True)
class Receipt:
    plan_sha: str
    candidate_sha: str
    base_sha: str
    manifest_sha: str
    fixture_sha: str
    gate_id: str
    evidence_sha: str
    status: str
    reason: str | None = None
    witness: Witness | None = None
    def __post_init__(self):
        for s in (self.plan_sha,self.candidate_sha,self.base_sha,self.manifest_sha,
                  self.fixture_sha,self.evidence_sha): digest(s)
        ident(self.gate_id)
        require(type(self.status) is str and self.status in ("PASS","FAIL","UNKNOWN"))
        if self.status=="PASS":
            require(self.reason is None and self.witness is None)
        elif self.status=="UNKNOWN":
            require(type(self.reason) is str and self.reason in UNKNOWN_REASONS and self.witness is None)
        else:
            require(type(self.reason) is str and self.reason in FAIL_REASONS)
            if self.witness is not None:
                require(self.reason=="assertion" and type(self.witness) is Witness)
                self.witness.__post_init__()

@dataclass(frozen=True,slots=True)
class GateState:
    gate_id: str
    status: str

@dataclass(frozen=True,slots=True)
class Report:
    plan_sha: str
    state: str
    gates: tuple[GateState,...]
    receipt_sha: tuple[str,...]
    failure_witness: Witness | None
    next_gate: str | None
    advisory_only: bool = True

def evaluate(plan: Plan, receipts: tuple[Receipt,...]) -> Report:
    """Check exact ordered prefix. Digest references are not proof of actual execution."""
    require(type(plan) is Plan)
    plan.__post_init__()
    key = plan.plan_sha
    require(type(receipts) is tuple and len(receipts) <= len(plan.gates))
    results=[]; hashes=[]; seen=set(); witness=None; stopped=False
    for n,receipt in enumerate(receipts):
        require(not stopped and type(receipt) is Receipt)
        receipt.__post_init__()
        gate=plan.gates[n]
        require(receipt.plan_sha==key and receipt.candidate_sha==plan.candidate_sha
                and receipt.base_sha==plan.base_sha and receipt.manifest_sha==plan.manifest_sha
                and receipt.fixture_sha==gate.fixture_sha and receipt.gate_id==gate.gate_id)
        require(receipt.evidence_sha not in seen); seen.add(receipt.evidence_sha)
        if receipt.witness is not None:
            w=receipt.witness
            require(gate.assertion_id is not None and w.assertion_id==gate.assertion_id
                    and type(w.expected) is type(gate.expected) and w.expected==gate.expected)
            witness=w
        results.append(GateState(gate.gate_id,receipt.status))
        hashes.append(canonical_hash({"schema":"advisory-observation-v1",**asdict(receipt)}))
        stopped=receipt.status!="PASS"
    count=len(results)
    result=results[-1].status if results else None
    state={"FAIL":"REJECTED","UNKNOWN":"INCONCLUSIVE"}.get(result,
            "ALL_OBSERVED_PASS" if count==len(plan.gates) else "PENDING")
    results.extend(GateState(g.gate_id,"NOT_RUN") for g in plan.gates[count:])
    return Report(key,state,tuple(results),tuple(hashes),witness,
                  plan.gates[count].gate_id if state=="PENDING" else None)
