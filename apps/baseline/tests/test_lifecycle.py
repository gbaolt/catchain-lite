"""Happy path: the worked CI example end to end, plus retire/certify/revoke."""

from __future__ import annotations

import pytest

from catchain_baseline.misuse import (ALPHA, BETA, BUFFER, DUE, MANAGER, NOW, OBJ, SUBJ, YEAR, drive)
from catchain_baseline.registry import ISSUED, REVOKED, VERIFIED, RegistryError, h32

from conftest import require_pg

require_pg()

CRITERIA = [8498, 8000, 7000, 0, 8333]
SCORES = [8000, 9000, 7500, 8500, 9000]


def ref_ci(criteria: list[int], scores: list[int]) -> int:
    """Python floor-division reference for CredibilityIndex.computeCI."""
    o = sum(w * c for w, c in zip(OBJ, criteria))
    s = sum(w * c for w, c in zip(SUBJ, scores))
    return (ALPHA * o + BETA * s) // 10**8


def build_worked_example(reg, entity: str = "entity2") -> int:
    """Nine prior projects shape the history so the tenth gets exactly CRITERIA.

    TIME 8000: 10 reports, 8 on time (2 priors report late).
    FULF 7000: 9 prior verifications with 6 met, plus the tenth met -> 7/10.
    COMP 0: annual 12000 > target 10000.  TRAN 8333: 5 of 6 disclosures.
    CRR 8498: verified 8498 of baseline 10000.
    """
    for i in range(9):
        late = i < 2
        met = i < 6
        pid = reg.register_project(entity, YEAR, 1_000, NOW + 100 if late else DUE, h32(f"pdd{i}"))
        cert = reg.assign_certifier(MANAGER, pid)
        reg.validate(cert, pid, True, h32(f"val{i}"))
        reg.submit_monitoring_report(entity, pid, h32(f"rep{i}"), 0b111111, now=NOW + 1_000)
        reg.verify_project(cert, pid, 1_200, 1_100 if met else 900, 9_000, h32(f"ver{i}"), SCORES)
    pid = reg.register_project(entity, YEAR, 8_000, DUE, h32("pdd-final"))
    cert = reg.assign_certifier(MANAGER, pid)
    reg.validate(cert, pid, True, h32("val-final"))
    reg.submit_monitoring_report(entity, pid, h32("rep-final"), 0b011111, now=NOW + 1_000)
    crit = reg.verify_project(cert, pid, 10_000, 8_498, 12_000, h32("ver-final"), SCORES)
    assert crit == CRITERIA + SCORES
    return pid


def test_worked_example_ci_and_conservation(reg):
    pid = build_worked_example(reg)
    assert reg.project(pid)["state"] == VERIFIED
    ci = reg.approve_issuance(MANAGER, pid)
    expected_ci = ref_ci(CRITERIA, SCORES)
    assert ci == expected_ci == 7736
    p = reg.project(pid)
    assert p["state"] == ISSUED
    assert p["ci_bps"] == expected_ci
    assert p["reward"] == 8_498 * expected_ci // 10_000
    assert p["reward"] + p["buffer"] == p["verified_t"] == 8_498
    assert reg.balance("entity2", pid) == p["reward"]
    assert reg.balance(BUFFER, pid) == p["buffer"]


def test_retire_certify_revoke(reg):
    pid = build_worked_example(reg)
    reg.approve_issuance(MANAGER, pid)
    e = "entity2"
    with pytest.raises(RegistryError, match="gap not covered"):
        reg.certify(e, YEAR)
    reg.retire(e, pid, 2_000, YEAR, h32("claim"))  # gap = 12000 - 10000
    assert reg.certify(e, YEAR) == 2_000
    with pytest.raises(RegistryError, match="already certified"):
        reg.certify(e, YEAR)
    # Shortfall 2000 exceeds the 1924 buffer: like the contract, burn min(shortfall, buffer).
    p = reg.project(pid)
    reg.revoke(MANAGER, pid, "fraud found")
    assert reg.balance(e, pid) == 0
    assert reg.balance(BUFFER, pid) == 0
    row = reg.conn.execute("SELECT burned, from_buffer FROM v_revocations WHERE project_id = %s",
                           (pid,)).fetchone()
    assert (row[0], row[1]) == (p["reward"] - 2_000, p["buffer"])

    pid = drive(reg, e, ISSUED)
    reg.retire(e, pid, 50, YEAR, h32("claim-2"))
    reward = reg.project(pid)["reward"]
    reg.revoke(MANAGER, pid, "fraud found")
    p = reg.project(pid)
    assert p["state"] == REVOKED
    # Entity held reward-50; the 50 shortfall comes out of the buffer.
    assert reg.balance(e, pid) == 0
    assert reg.balance(BUFFER, pid) == p["buffer"] - 50
    # Conservation per token: balances + retired + revoked == minted.
    revoked = int(reg.conn.execute("SELECT burned + from_buffer FROM v_revocations WHERE project_id = %s",
                                   (pid,)).fetchone()[0])
    retired = int(reg.conn.execute("SELECT sum(amount) FROM v_retirements WHERE token_id = %s",
                                   (pid,)).fetchone()[0])
    held = int(reg.conn.execute("SELECT coalesce(sum(amount), 0) FROM v_balances WHERE token_id = %s",
                                (pid,)).fetchone()[0])
    assert revoked == reward
    assert held + retired + revoked == p["verified_t"]


def test_transfer_moves_balance(reg):
    pid = drive(reg, "entity2", ISSUED)
    bal = reg.balance("entity2", pid)
    reg.transfer("entity2", "entity2", "entity3", pid, 10)
    assert reg.balance("entity2", pid) == bal - 10
    assert reg.balance("entity3", pid) == 10


def test_rejected_project_is_terminal(reg):
    from catchain_baseline.registry import ASSIGNED, REJECTED

    pid = drive(reg, "entity2", ASSIGNED)
    cert = reg.project(pid)["certifier"]
    reg.validate(cert, pid, False, h32("no"))
    assert reg.project(pid)["state"] == REJECTED
    with pytest.raises(RegistryError, match="bad state"):
        reg.validate(cert, pid, True, h32("yes"))
