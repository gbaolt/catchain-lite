"""T4 security and misuse tests (Week 4 Table B5) plus Hypothesis fuzzing.

CATCHAIN_FUZZ_EXAMPLES sets the number of Hypothesis examples per fuzz test
(registered plan: 200, seed 355; default 25 keeps CI fast).
"""

import os

import ape
import pytest
from hypothesis import HealthCheck, given, seed, settings
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, initialize, invariant, rule

from catchain_chain import misuse
from catchain_chain.system import BUFFER, ENT2, ENT3, account_of, deploy_system, h, lifecycle

N = int(os.environ.get("CATCHAIN_FUZZ_EXAMPLES", "25"))
FUZZ = settings(
    max_examples=N,
    deadline=None,
    suppress_health_check=[HealthCheck.function_scoped_fixture, HealthCheck.too_slow],
)
GOAL = misuse.GOAL


@pytest.fixture
def ctx(project, accts, chain):
    return misuse.Ctx(project, accts, chain)


@pytest.mark.parametrize("case", misuse.CASES, ids=lambda c: c.__name__)
def test_misuse_case(ctx, case):
    obs = case(ctx)
    assert obs.passed, obs.row()


# ---------------------------------------------------------------- fuzz


@pytest.fixture
def reported(system, chain):
    pid, _ = lifecycle(system, misuse._spec(), chain, stop_after="REPORTED", goal_target=GOAL)
    return pid


@seed(355)
@FUZZ
@given(caller=st.integers(min_value=0, max_value=19))
def test_T4_01_fuzz_random_callers(system, reported, accounts, caller):
    assigned = system.registry.projects(reported).certifier
    who = list(accounts)[caller]
    if who.address == assigned:
        return
    with ape.reverts():
        system.registry.verifyProject(reported, 2530, 2150, 1, h("v"), [1] * 5, sender=who)
    assert system.state(reported) == "REPORTED"


@seed(355)
@FUZZ
@given(amount=st.integers(min_value=0, max_value=2**64))
def test_T4_03_fuzz_retire_amounts(system, chain, accts, amount):
    pid, _ = lifecycle(system, misuse._spec(label=f"r{amount}"), chain, goal_target=GOAL)
    ent = accts[ENT2]
    bal = system.credit.balanceOf(ent, pid)
    if 0 < amount <= bal:
        system.credit.retire(pid, amount, 2027, h("c"), sender=ent)
    else:
        with ape.reverts():
            system.credit.retire(pid, amount, 2027, h("c"), sender=ent)
    c = system.credit
    assert c.total_supply(pid) + c.retired(pid) + c.revoked(pid) == c.minted(pid)


@seed(355)
@FUZZ
@given(
    baseline=st.integers(min_value=0, max_value=2**256 - 1),
    verified=st.integers(min_value=0, max_value=2**256 - 1),
    score=st.integers(min_value=0, max_value=2**256 - 1),
)
def test_T4_05_fuzz_verify_inputs(system, reported, baseline, verified, score):
    cert = account_of(system, system.registry.projects(reported).certifier)
    valid = 0 < verified <= baseline and score <= 10_000 and verified * 10_000 < 2**256
    if valid:
        return  # only out-of-range inputs are of interest here
    with ape.reverts():
        system.registry.verifyProject(reported, baseline, verified, 1, h("v"), [score] * 5, sender=cert)
    assert system.state(reported) == "REPORTED"


# ---------------------------------------------------------------- stateful invariant (T4-02/03)


class CreditMachine(RuleBasedStateMachine):
    """Random sequences of issue / transfer / retire / revoke / double-issue / buffer moves."""

    project = None
    accts = None
    chain = None

    @initialize()
    def setup(self):
        self.sys = deploy_system(self.project, self.accts)
        self.ids: list[int] = []
        self.n = 0

    @rule(verified=st.integers(min_value=1, max_value=5000))
    def issue(self, verified):
        self.n += 1
        spec = misuse._spec(label=f"s{self.n}")
        spec.verified_t, spec.baseline_t = verified, verified + 100
        pid, _ = lifecycle(self.sys, spec, self.chain, goal_target=GOAL)
        self.ids.append(pid)

    @rule(k=st.integers(min_value=0, max_value=99), amount=st.integers(min_value=0, max_value=6000))
    def transfer(self, k, amount):
        if not self.ids:
            return
        pid = self.ids[k % len(self.ids)]
        ent, to = self.accts[ENT2], self.accts[ENT3]
        try:
            self.sys.credit.safeTransferFrom(ent, to, pid, amount, b"", sender=ent)
        except ape.exceptions.ContractLogicError:
            pass

    @rule(k=st.integers(min_value=0, max_value=99), amount=st.integers(min_value=0, max_value=6000))
    def retire(self, k, amount):
        if not self.ids:
            return
        pid = self.ids[k % len(self.ids)]
        try:
            self.sys.credit.retire(pid, amount, 2027, h("c"), sender=self.accts[ENT2])
        except ape.exceptions.ContractLogicError:
            pass

    @rule(k=st.integers(min_value=0, max_value=99))
    def revoke(self, k):
        if not self.ids:
            return
        try:
            self.sys.registry.revoke(self.ids[k % len(self.ids)], h("r"), sender=self.sys.manager)
        except ape.exceptions.ContractLogicError:
            pass

    @rule(k=st.integers(min_value=0, max_value=99))
    def double_issue(self, k):
        if not self.ids:
            return
        with ape.reverts("bad state"):
            self.sys.registry.approveIssuance(self.ids[k % len(self.ids)], sender=self.sys.manager)

    @rule(k=st.integers(min_value=0, max_value=99))
    def move_buffer(self, k):
        if not self.ids:
            return
        buf = self.accts[BUFFER]
        with ape.reverts("buffer locked"):
            self.sys.credit.safeTransferFrom(buf, self.accts[ENT3], self.ids[k % len(self.ids)], 1, b"", sender=buf)

    @invariant()
    def conservation(self):
        c = self.sys.credit
        for pid in getattr(self, "ids", []):
            assert c.total_supply(pid) + c.retired(pid) + c.revoked(pid) == c.minted(pid)
            assert c.minted(pid) == self.sys.registry.projects(pid).verified_t


def test_T4_02_stateful_conservation(project, accts, chain):
    CreditMachine.project, CreditMachine.accts, CreditMachine.chain = project, accts, chain
    machine_settings = settings(
        max_examples=max(N // 5, 2) if N < 200 else 200,
        stateful_step_count=20,
        deadline=None,
        suppress_health_check=list(HealthCheck),
    )
    test = seed(355)(CreditMachine.TestCase)
    test.settings = machine_settings
    test().runTest()
