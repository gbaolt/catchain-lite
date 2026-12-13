"""Every contract revert string is raised at least once, and the failed call changes nothing."""

from __future__ import annotations

import pytest

from catchain_baseline.misuse import (ALPHA, BETA, BUFFER, DUE, ENTITIES, MANAGER, NOW, OBJ, SUBJ, YEAR,
                                      drive)
from catchain_baseline.registry import ISSUED, REGISTERED, REPORTED, VALIDATED, RegistryError, h32

from conftest import require_pg

require_pg()

E = ENTITIES[1]


def _cert(reg, pid):
    return reg.project(pid)["certifier"]


def access_denied(reg):
    return lambda: reg.set_weights(E, OBJ, SUBJ, ALPHA, BETA)


def bad_state(reg):
    pid = drive(reg, E, REGISTERED)
    return lambda: reg.approve_issuance(MANAGER, pid)


def weights_locked(reg):
    drive(reg, E, ISSUED)
    return lambda: reg.set_weights(MANAGER, OBJ, SUBJ, ALPHA, BETA)


def bad_weights(reg):
    return lambda: reg.set_weights(MANAGER, [2000, 2000, 2000, 2000, 1999], SUBJ, ALPHA, BETA)


def not_certifier(reg):
    return lambda: reg.add_certifier(MANAGER, E)


def not_entity(reg):
    pid = drive(reg, E, VALIDATED)
    return lambda: reg.submit_monitoring_report(ENTITIES[2], pid, h32("r"), 1)


def zero_target(reg):
    return lambda: reg.publish_goal(E, YEAR + 1, 0, h32("g"))


def empty_hash(reg):
    return lambda: reg.publish_goal(E, YEAR + 1, 100, bytes(32))


def past_year(reg):
    return lambda: reg.publish_goal(E, 2026, 100, h32("g"))


def goal_exists(reg):
    return lambda: reg.publish_goal(E, YEAR, 100, h32("g2"))


def no_goal(reg):
    return lambda: reg.register_project(E, YEAR + 5, 100, DUE, h32("p"))


def zero_amount(reg):
    pid = drive(reg, E, ISSUED)
    return lambda: reg.retire(E, pid, 0, YEAR, h32("c"))


def no_eligible_certifier(reg):
    for c in ("certifier1", "certifier2", "certifier3"):
        reg.set_affiliation(MANAGER, c, ENTITIES[0], True)
    pid = drive(reg, ENTITIES[0], REGISTERED)
    return lambda: reg.assign_certifier(MANAGER, pid)


def bad_mask(reg):
    pid = drive(reg, E, VALIDATED)
    return lambda: reg.submit_monitoring_report(E, pid, h32("r"), 64)


def bad_amount(reg):
    pid = drive(reg, E, REPORTED)
    return lambda: reg.verify_project(_cert(reg, pid), pid, 100, 101, 1, h32("v"), [1] * 5)


def score_too_high(reg):
    pid = drive(reg, E, REPORTED)
    return lambda: reg.verify_project(_cert(reg, pid), pid, 100, 100, 1, h32("v"), [1, 1, 1, 1, 10_001])


def buffer_locked(reg):
    pid = drive(reg, E, ISSUED)
    return lambda: reg.transfer(BUFFER, BUFFER, E, pid, 1)


def insufficient_balance(reg):
    pid = drive(reg, E, ISSUED)
    return lambda: reg.transfer(E, E, ENTITIES[2], pid, reg.balance(E, pid) + 1)


def gap_not_covered(reg):
    drive(reg, E, ISSUED, annual=12_000)
    return lambda: reg.certify(E, YEAR)


def already_certified(reg):
    drive(reg, E, ISSUED, annual=9_000)  # annual below target: gap 0
    reg.certify(E, YEAR)
    return lambda: reg.certify(E, YEAR)


CASES = {
    "access denied": access_denied,
    "bad state": bad_state,
    "weights locked": weights_locked,
    "bad weights": bad_weights,
    "not certifier": not_certifier,
    "not entity": not_entity,
    "zero target": zero_target,
    "empty hash": empty_hash,
    "past year": past_year,
    "goal exists": goal_exists,
    "no goal": no_goal,
    "zero amount": zero_amount,
    "no eligible certifier": no_eligible_certifier,
    "bad mask": bad_mask,
    "bad amount": bad_amount,
    "score > 10000": score_too_high,
    "buffer locked": buffer_locked,
    "insufficient balance": insufficient_balance,
    "gap not covered": gap_not_covered,
    "already certified": already_certified,
}


@pytest.mark.parametrize("message", list(CASES))
def test_revert_message(ctx, reg, message):
    call = CASES[message](reg)
    before = ctx.snapshot()
    with pytest.raises(RegistryError) as exc:
        call()
    assert exc.value.reason == message
    assert ctx.snapshot() == before


def test_register_zero_expected(reg):
    with pytest.raises(RegistryError, match="zero amount"):
        reg.register_project(E, YEAR, 0, DUE, h32("p"))


def test_validate_by_wrong_certifier(reg):
    pid = drive(reg, E, REGISTERED)
    cert = reg.assign_certifier(MANAGER, pid)
    other = next(c for c in ("certifier1", "certifier2") if c != cert)
    with pytest.raises(RegistryError, match="not certifier"):
        reg.validate(other, pid, True, h32("v"))


def test_due_date_must_be_future(reg):
    with pytest.raises(RegistryError, match="past due date"):
        reg.register_project(E, YEAR, 100, NOW, h32("p"))


def test_register_empty_pdd_hash(reg):
    with pytest.raises(RegistryError, match="empty hash"):
        reg.register_project(E, YEAR, 100, DUE, bytes(32))


def test_entity_role_checks_say_not_entity(reg):
    with pytest.raises(RegistryError, match="not entity"):
        reg.publish_goal(MANAGER, YEAR + 1, 100, h32("g"))
    with pytest.raises(RegistryError, match="not entity"):
        reg.certify(MANAGER, YEAR)


def test_certifier_added_once(reg):
    with pytest.raises(RegistryError, match="already added"):
        reg.add_certifier(MANAGER, "certifier1")


def test_buffer_cannot_retire(reg):
    pid = drive(reg, E, ISSUED)
    with pytest.raises(RegistryError, match="buffer locked"):
        reg.retire(BUFFER, pid, 1, YEAR, h32("c"))


def test_transfer_by_non_owner(reg):
    pid = drive(reg, E, ISSUED)
    with pytest.raises(RegistryError, match="caller is not token owner or approved"):
        reg.transfer(ENTITIES[2], E, ENTITIES[2], pid, 1)


def test_certify_without_verification_is_no_goal(reg):
    with pytest.raises(RegistryError, match="no goal"):
        reg.certify(E, YEAR)


def test_out_of_range_uint256_rejected(reg):
    pid = drive(reg, E, REPORTED)
    with pytest.raises(RegistryError, match="uint256"):
        reg.verify_project(_cert(reg, pid), pid, 2**256, 1, 1, h32("v"), [1] * 5)
