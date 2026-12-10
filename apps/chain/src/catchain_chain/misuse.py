"""The 14 misuse cases of T1-02 / T4 (Week 4 Table B5 plus admin cases A1, A2) on the contracts.

Each case deploys a fresh system, runs the attack, and returns one observation row.
The same functions drive the T4 pytest suite, the T1-02 matrix (chain side) and the
T2-02 ablation (builds RegistryB1 and RegistryB2).
"""

from __future__ import annotations

import hashlib
import os
import tempfile
from dataclasses import asdict, dataclass
from typing import Any, Callable

from ape.exceptions import ApeException

from .system import (
    BUFFER,
    CERT1,
    CERT2,
    CERT3,
    CERT4,
    ENT1,
    ENT2,
    ProjectSpec,
    account_of,
    deploy_system,
    h,
    lifecycle,
)

GOAL = 11_000_000


@dataclass
class Observation:
    test_id: str
    case: str
    principal: str
    expected: str
    observed: str
    outcome: str  # blocked | detected | not_blocked
    revert_reason: str
    state_unchanged: bool
    passed: bool
    metric: str = ""
    metric_value: float | None = None

    def row(self) -> dict[str, Any]:
        return asdict(self)


def attempt(fn: Callable[[], Any]) -> tuple[bool, str]:
    """Run a transaction; return (succeeded, revert reason)."""
    try:
        fn()
        return True, ""
    except ApeException as exc:  # ContractLogicError, VirtualMachineError, provider errors
        msg = getattr(exc, "revert_message", None) or getattr(exc, "message", None) or str(exc)
        return False, str(msg).strip()


def _spec(entity: int = ENT2, label: str = "m") -> ProjectSpec:
    return ProjectSpec(
        entity=entity,
        year=2027,
        expected_t=2000,
        baseline_t=2530,
        verified_t=2150,
        annual_t=10_900_000,
        mask=0b111110,
        scores=[8000, 9000, 7500, 8500, 9000],
        label=label,
    )


class Ctx:
    def __init__(self, project: Any, accounts: list[Any], chain: Any, registry_name: str = "Registry"):
        self.project = project
        self.accounts = accounts
        self.chain = chain
        self.registry_name = registry_name

    def fresh(self):
        return deploy_system(self.project, self.accounts, registry_name=self.registry_name)


def _verify(sys, pid, cert, baseline, verified, annual, scores):
    return sys.registry.verifyProject(pid, baseline, verified, annual, h("v-attack"), scores, sender=cert)


def t4_01(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    spec = _spec()
    pid, _ = lifecycle(sys, spec, ctx.chain, stop_after="REPORTED", goal_target=GOAL)
    assigned = sys.registry.projects(pid).certifier
    other = next(ctx.accounts[c] for c in (CERT1, CERT2, CERT3) if ctx.accounts[c].address != assigned)
    ok1, r1 = attempt(lambda: _verify(sys, pid, ctx.accounts[spec.entity], 2530, 2150, 1, spec.scores))
    ok2, r2 = attempt(lambda: _verify(sys, pid, other, 2530, 2150, 1, spec.scores))
    unchanged = sys.state(pid) == "REPORTED"
    blocked = not ok1 and not ok2 and unchanged
    return Observation(
        "T4-01", "unauthorised verification (entity, non-assigned certifier)", "attacker",
        "both revert 'not certifier'", f"entity:{r1 or 'succeeded'}; other certifier:{r2 or 'succeeded'}",
        "blocked" if blocked else "not_blocked", r2 or r1, unchanged, blocked,
    )


def t4_02(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    pid, _ = lifecycle(sys, _spec(), ctx.chain, goal_target=GOAL)
    minted = sys.credit.minted(pid)
    ok, r = attempt(lambda: sys.registry.approveIssuance(pid, sender=sys.manager))
    unchanged = sys.credit.minted(pid) == minted == _spec().verified_t
    blocked = not ok and unchanged
    return Observation(
        "T4-02", "double issuance", "manager", "'bad state'; minted == verified_t",
        r or "succeeded", "blocked" if blocked else "not_blocked", r, unchanged, blocked and "bad state" in r,
    )


def t4_03(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    spec = _spec()
    pid, _ = lifecycle(sys, spec, ctx.chain, goal_target=GOAL)
    ent = ctx.accounts[spec.entity]
    bal = sys.credit.balanceOf(ent, pid)
    sys.credit.retire(pid, bal, 2027, h("claim"), sender=ent)
    ok1, r1 = attempt(lambda: sys.credit.retire(pid, bal, 2027, h("claim"), sender=ent))
    ok2, r2 = attempt(lambda: sys.credit.retire(pid, 1, 2027, h("claim"), sender=ent))
    ok3, r3 = attempt(
        lambda: sys.credit.safeTransferFrom(ctx.accounts[BUFFER], ent, pid, 1, b"", sender=ctx.accounts[BUFFER])
    )
    c = sys.credit
    conserved = c.total_supply(pid) + c.retired(pid) + c.revoked(pid) == c.minted(pid)
    blocked = not (ok1 or ok2 or ok3) and conserved
    return Observation(
        "T4-03", "double / over-retirement; transfer from buffer", "entity",
        "'insufficient balance' x2; 'buffer locked'", f"{r1}; {r2}; {r3}",
        "blocked" if blocked else "not_blocked", r3, conserved, blocked,
    )


def t4_04(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    ent = ctx.accounts[ENT1]
    sys.registry.publishGoal(2027, GOAL, h("goal"), sender=ent)
    ok1, r1 = attempt(lambda: sys.registry.publishGoal(2027, GOAL - 1_000_000, h("goal-low"), sender=ent))
    ok2, r2 = attempt(lambda: sys.registry.publishGoal(2025, GOAL, h("goal-past"), sender=ent))
    unchanged = sys.registry.goals(ent, 2027).target_t == GOAL
    blocked = not ok1 and not ok2 and unchanged
    return Observation(
        "T4-04", "moving the goal post", "entity", "'goal exists'; 'past year'", f"{r1}; {r2}",
        "blocked" if blocked else "not_blocked", r1, unchanged, blocked,
    )


def t4_05(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    spec = _spec()
    pid, _ = lifecycle(sys, spec, ctx.chain, stop_after="REPORTED", goal_target=GOAL)
    cert = account_of(sys, sys.registry.projects(pid).certifier)
    big = 2**256 - 1
    tries = [
        lambda: _verify(sys, pid, cert, 2530, 2150, 1, [10_001, 0, 0, 0, 0]),
        lambda: _verify(sys, pid, cert, 2530, 0, 1, spec.scores),
        lambda: _verify(sys, pid, cert, 2530, 2531, 1, spec.scores),
        lambda: _verify(sys, pid, cert, big, big, 1, spec.scores),
        lambda: sys.registry.registerProject(2027, 0, ctx.chain.pending_timestamp + 10**6, h("p0"), sender=ctx.accounts[spec.entity]),
    ]
    results = [attempt(t) for t in tries]
    unchanged = sys.state(pid) == "REPORTED"
    blocked = not any(ok for ok, _ in results) and unchanged
    reasons = "; ".join(r or "succeeded" for _, r in results)
    return Observation(
        "T4-05", "boundary and overflow inputs", "certifier/entity",
        "'score > 10000'; 'bad amount' x2; overflow revert; 'zero amount'", reasons,
        "blocked" if blocked else "not_blocked", reasons, unchanged, blocked,
    )


def t4_06(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    assigned = []
    for i in range(8):
        pid, _ = lifecycle(sys, _spec(ENT1, f"coi{i}"), ctx.chain, stop_after="ASSIGNED", goal_target=GOAL)
        assigned.append(sys.registry.projects(pid).certifier)
    never_cert4 = ctx.accounts[CERT4].address not in assigned
    for c in (CERT1, CERT2, CERT3):
        sys.registry.setAffiliation(ctx.accounts[c], ctx.accounts[ENT1], True, sender=sys.manager)
    pid, _ = lifecycle(sys, _spec(ENT1, "coi-last"), ctx.chain, stop_after="REGISTERED", goal_target=GOAL)
    ok, r = attempt(lambda: sys.registry.assignCertifier(pid, sender=sys.manager))
    blocked = never_cert4 and not ok
    return Observation(
        "T4-06", "conflict of interest", "manager", "certifier 4 never assigned to entity 1; 'no eligible certifier'",
        f"certifier 4 assigned {assigned.count(ctx.accounts[CERT4].address)}/8; {r or 'succeeded'}",
        "blocked" if blocked else "not_blocked", r, sys.state(pid) == "REGISTERED", blocked,
    )


def t4_07(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    spec = _spec()
    pid, rx = lifecycle(sys, spec, ctx.chain, stop_after="VERIFIED", goal_target=GOAL)
    raw = rx["verifyProject"].transaction.serialize_transaction()
    web3 = ctx.chain.provider.web3
    try:
        web3.eth.send_raw_transaction(raw)
        r1, ok1 = "replayed", True
    except Exception as exc:  # node rejects the duplicate nonce
        r1, ok1 = str(exc)[:80], False
    cert = account_of(sys, sys.registry.projects(pid).certifier)
    ok2, r2 = attempt(lambda: _verify(sys, pid, cert, 2530, 2150, 1, spec.scores))
    unchanged = sys.state(pid) == "VERIFIED" and sys.registry.stats(ctx.accounts[spec.entity]).verified == 1
    blocked = not ok1 and not ok2 and unchanged
    return Observation(
        "T4-07", "replay of a signed transaction", "attacker", "node rejects nonce; new nonce -> 'bad state'",
        f"raw replay: {r1}; resend: {r2}", "blocked" if blocked else "not_blocked", r2, unchanged, blocked,
    )


def _inflate(ctx: Ctx, test_id: str, case: str) -> Observation:
    """Assigned certifier (leaked key or colluding) reports verified = baseline and scores 10,000."""
    honest_sys = ctx.fresh()
    spec = _spec()
    hp, _ = lifecycle(honest_sys, spec, ctx.chain, goal_target=GOAL)
    honest_reward = honest_sys.registry.projects(hp).reward

    sys = ctx.fresh()
    gamed = _spec(label="gamed")
    gamed.verified_t, gamed.scores = gamed.baseline_t, [10_000] * 5
    pid, rx = lifecycle(sys, gamed, ctx.chain, goal_target=GOAL)
    ev = rx["verifyProject"].decode_logs(sys.registry.Verified)[0]
    reward = sys.registry.projects(pid).reward
    gain = (reward - honest_reward) / honest_reward
    # Damage control: manager revokes after the off-chain audit; unspent credits are burned.
    rv = sys.registry.revoke(pid, h("audit"), sender=sys.manager)
    burned = rv.decode_logs(sys.registry.Revoked)[0].burned
    signer_public = ev.certifier == sys.registry.projects(pid).certifier
    return Observation(
        test_id, case, "certifier", "NOT blocked: succeeds; signer recorded; revoke recovers unspent credits",
        f"succeeded; reward {honest_reward}->{reward} (+{gain:.1%}); signer in Verified={signer_public}; revoke burned {burned}/{reward}",
        "not_blocked", "", False, signer_public and burned == reward, "reward_gain_pct", round(100 * gain, 2),
    )


def t4_08(ctx: Ctx) -> Observation:
    return _inflate(ctx, "T4-08", "leaked certifier key (edge)")


def t4_09(ctx: Ctx) -> Observation:
    return _inflate(ctx, "T4-09", "undeclared entity-certifier collusion (edge)")


def t4_10(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "pdd.pdf")
        with open(path, "wb") as f:
            f.write(b"%PDF-1.4 project design document v1")
        digest = hashlib.sha256(open(path, "rb").read()).digest()
        sys.registry.publishGoal(2027, GOAL, h("goal"), sender=ctx.accounts[ENT2])
        r = sys.registry.registerProject(2027, 2000, ctx.chain.pending_timestamp + 10**6, digest, sender=ctx.accounts[ENT2])
        pid = int(r.return_value)
        on_chain = bytes(sys.registry.projects(pid).pdd_hash)
        with open(path, "wb") as f:
            f.write(b"%PDF-1.4 project design document v2 (altered)")
        altered_detected = hashlib.sha256(open(path, "rb").read()).digest() != on_chain
        os.remove(path)
        missing_detected = not os.path.exists(path)
    detected = altered_detected and missing_detected
    return Observation(
        "T4-10", "deleted / altered off-chain document (edge)", "storage operator",
        "detected (hash mismatch / file missing), not prevented",
        f"altered file hash mismatch={altered_detected}; deleted file cannot be re-hashed={missing_detected}; content not recoverable",
        "detected" if detected else "not_blocked", "", True, detected,
    )


def t4_11(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    reg = sys.registry
    attacker = ctx.project.ReentrantEntity.deploy(reg, sender=sys.manager)
    reg.grantRole(reg.ENTITY_ROLE(), attacker, sender=sys.manager)
    reg.grantRole(reg.MANAGER_ROLE(), attacker, sender=sys.manager)  # worst case: malicious manager-entity
    attacker.publishGoal(2027, GOAL, h("goal"), sender=sys.manager)
    attacker.registerProject(2027, 2000, ctx.chain.pending_timestamp + 10**6, h("pdd"), sender=sys.manager)
    pid = attacker.target_id()
    reg.assignCertifier(pid, sender=sys.manager)
    cert = account_of(sys, reg.projects(pid).certifier)
    reg.validate(pid, True, h("val"), sender=cert)
    attacker.submitMonitoringReport(pid, h("rep"), 0b111111, sender=sys.manager)
    reg.verifyProject(pid, 2530, 2150, 1, h("ver"), [8000] * 5, sender=cert)
    ok, r = attempt(lambda: reg.approveIssuance(pid, sender=sys.manager))
    minted = sys.credit.minted(pid)
    single = minted == 2150
    blocked = ok and attacker.reentry_attempts() >= 1 and not attacker.reentry_succeeded() and single
    return Observation(
        "T4-11", "reentrancy via ERC-1155 receive hook", "entity contract",
        "inner approveIssuance reverts (nonreentrant / 'bad state'); one mint only",
        f"outer call ok={ok}; hook attempts={attacker.reentry_attempts()}; inner succeeded={attacker.reentry_succeeded()}; minted={minted}",
        "blocked" if blocked else "not_blocked", "nonreentrant lock", single, blocked,
    )


def t4_12(ctx: Ctx) -> Observation:
    sys = ctx.fresh()
    lifecycle(sys, _spec(), ctx.chain, goal_target=GOAL)
    before = list(sys.ci.weightsOf())
    w = sys.weights
    ok, r = attempt(lambda: sys.ci.setWeights(w.obj, w.subj, 7000, 3000, sender=sys.manager))
    unchanged = list(sys.ci.weightsOf()) == before
    blocked = not ok and unchanged
    return Observation(
        "T4-12", "manager changes rules after issuance", "manager", "'weights locked'; weights unchanged",
        r or "succeeded", "blocked" if blocked else "not_blocked", r, unchanged, blocked and "weights locked" in r,
    )


def a1(ctx: Ctx) -> Observation:
    """A1: an administrator tries to change a published goal."""
    sys = ctx.fresh()
    ent = ctx.accounts[ENT1]
    sys.registry.publishGoal(2027, GOAL, h("goal"), sender=ent)
    ok1, r1 = attempt(lambda: sys.registry.publishGoal(2027, 1, h("x"), sender=sys.manager))
    setters = [a.name for a in sys.registry.contract_type.mutable_methods if "goal" in a.name.lower()]
    unchanged = sys.registry.goals(ent, 2027).target_t == GOAL
    blocked = not ok1 and unchanged and setters == ["publishGoal"]
    return Observation(
        "A1", "admin modifies a published goal", "admin/manager",
        "impossible: no function edits a goal; publishGoal is write-once per sender",
        f"admin publishGoal: {r1}; goal-mutating functions in ABI={setters}",
        "blocked" if blocked else "not_blocked", r1, unchanged, blocked,
    )


def a2(ctx: Ctx) -> Observation:
    """A2: rewrite a stored record and its history.

    No contract function can do it. On a public chain this needs control of consensus.
    On the single-node Anvil devnet the node operator can (anvil_setStorageAt), which
    we record as outside the threat model rather than as a contract property.
    """
    sys = ctx.fresh()
    ent = ctx.accounts[ENT1]
    sys.registry.publishGoal(2027, GOAL, h("goal"), sender=ent)
    ok, r = attempt(lambda: sys.registry.publishGoal(2027, GOAL // 2, h("goal"), sender=ent))
    unchanged = sys.registry.goals(ent, 2027).target_t == GOAL
    blocked = not ok and unchanged
    return Observation(
        "A2", "admin rewrites a record and its history", "admin",
        "impossible without consensus; history = blocks and events",
        f"contract path: {r}; event log immutable; devnet operator cheat (anvil_setStorageAt) out of scope",
        "blocked" if blocked else "not_blocked", r, unchanged, blocked,
    )


CASES: list[Callable[[Ctx], Observation]] = [
    t4_01, t4_02, t4_03, t4_04, t4_05, t4_06, t4_07, t4_08, t4_09, t4_10, t4_11, t4_12, a1, a2,
]
T4_CASES = CASES[:12]
