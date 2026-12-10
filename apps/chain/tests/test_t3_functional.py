"""T3 functional tests: one valid and one rejected case per external function (Week 4 Table B6)."""

import ape

from catchain_chain.system import (
    BUFFER,
    CERT1,
    CERT2,
    CERT3,
    CERT4,
    ENT1,
    ENT2,
    ENT3,
    account_of,
    ci_reference,
    deploy_system,
    h,
    lifecycle,
    unpack,
)

GOAL = 11_000_000


def issued(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, goal_target=GOAL)
    return pid


# ---------------------------------------------------------------- setWeights


def test_T3_01_setWeights_valid(system):
    w = system.weights
    rx = system.ci.setWeights(w.obj, w.subj, 6000, 4000, sender=system.manager)
    assert list(system.ci.weightsOf()) == [*w.obj, *w.subj, 6000, 4000]
    assert len(rx.decode_logs(system.ci.WeightsSet)) == 1


def test_T3_02_setWeights_rejected(system, accts):
    w = system.weights
    bad = [*w.obj[:4], w.obj[4] - 1]
    with ape.reverts("bad weights"):
        system.ci.setWeights(bad, w.subj, 5000, 5000, sender=system.manager)
    with ape.reverts("access denied"):
        system.ci.setWeights(w.obj, w.subj, 5000, 5000, sender=accts[ENT1])


def test_T3_03_setWeights_after_first_issuance(system, spec, chain):
    issued(system, spec, chain)
    w = system.weights
    with ape.reverts("weights locked"):
        system.ci.setWeights(w.obj, w.subj, 6000, 4000, sender=system.manager)


# ---------------------------------------------------------------- publishGoal


def test_T3_04_publishGoal_valid(system, accts):
    rx = system.registry.publishGoal(2027, GOAL, h("goal"), sender=accts[ENT1])
    g = system.registry.goals(accts[ENT1], 2027)
    assert g.target_t == GOAL and g.published_at > 0
    assert len(rx.decode_logs(system.registry.GoalPublished)) == 1


def test_T3_05_publishGoal_rejected(system, accts):
    system.registry.publishGoal(2027, GOAL, h("goal"), sender=accts[ENT1])
    with ape.reverts("goal exists"):
        system.registry.publishGoal(2027, GOAL - 1, h("goal2"), sender=accts[ENT1])
    with ape.reverts("past year"):
        system.registry.publishGoal(2025, GOAL, h("goal3"), sender=accts[ENT1])


# ---------------------------------------------------------------- registerProject


def test_T3_06_registerProject_valid(system, accts, chain):
    system.registry.publishGoal(2027, GOAL, h("goal"), sender=accts[ENT2])
    rx = system.registry.registerProject(2027, 2000, chain.pending_timestamp + 10**6, h("pdd"), sender=accts[ENT2])
    assert rx.return_value == 1
    assert system.state(1) == "REGISTERED"


def test_T3_07_registerProject_rejected(system, accts, chain):
    due = chain.pending_timestamp + 10**6
    with ape.reverts("no goal"):
        system.registry.registerProject(2027, 2000, due, h("pdd"), sender=accts[ENT2])
    system.registry.publishGoal(2027, GOAL, h("goal"), sender=accts[ENT2])
    with ape.reverts("zero amount"):
        system.registry.registerProject(2027, 0, due, h("pdd"), sender=accts[ENT2])


# ---------------------------------------------------------------- assignCertifier


def test_T3_08_assignCertifier_rotation(system, spec, chain, accts):
    spec.entity = ENT2
    got = []
    for i in range(4):
        spec.label = f"rot{i}"
        pid, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
        got.append(system.registry.projects(pid).certifier)
        assert system.state(pid) == "ASSIGNED"
    assert got == [accts[i].address for i in (CERT1, CERT2, CERT3, CERT4)]


def test_T3_09_assignCertifier_rejected(system, spec, chain, accts):
    for c in (CERT1, CERT2, CERT3):
        system.registry.setAffiliation(accts[c], accts[ENT1], True, sender=system.manager)
    spec.entity = ENT1
    pid, _ = lifecycle(system, spec, chain, stop_after="REGISTERED", goal_target=GOAL)
    with ape.reverts("no eligible certifier"):
        system.registry.assignCertifier(pid, sender=system.manager)
    spec.entity, spec.label = ENT2, "twice"
    pid2, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
    with ape.reverts("bad state"):
        system.registry.assignCertifier(pid2, sender=system.manager)


# ---------------------------------------------------------------- validate


def test_T3_10_validate_valid(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, stop_after="VALIDATED", goal_target=GOAL)
    assert system.state(pid) == "VALIDATED"


def test_T3_11_validate_wrong_certifier(system, spec, chain, accts):
    pid, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
    assigned = system.registry.projects(pid).certifier
    other = next(accts[c] for c in (CERT1, CERT2, CERT3) if accts[c].address != assigned)
    with ape.reverts("not certifier"):
        system.registry.validate(pid, True, h("v"), sender=other)


# ---------------------------------------------------------------- submitMonitoringReport


def test_T3_12_report_on_time(system, spec, chain):
    pid, rx = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    ev = rx["submitMonitoringReport"].decode_logs(system.registry.MonitoringReported)[0]
    assert bool(ev.on_time) and ev.disclosed == 5


def test_T3_13_report_rejected(system, spec, chain, accts):
    pid, _ = lifecycle(system, spec, chain, stop_after="VALIDATED", goal_target=GOAL)
    with ape.reverts("bad mask"):
        system.registry.submitMonitoringReport(pid, h("r"), 64, sender=accts[spec.entity])
    with ape.reverts("not entity"):
        system.registry.submitMonitoringReport(pid, h("r"), 1, sender=accts[ENT3])


# ---------------------------------------------------------------- verifyProject


def test_T3_14_verify_criteria_match_python(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, stop_after="VERIFIED", goal_target=GOAL)
    criteria = unpack(system.registry.projects(pid).criteria_packed, 10)
    crr = spec.verified_t * 10_000 // spec.baseline_t
    expected = [crr, 10_000, 10_000, 0, 5 * 10_000 // 6, *spec.scores]
    assert criteria == expected
    # with on-chain history: second project, late report, missed plan
    spec.label, spec.on_time, spec.verified_t = "second", False, 1500
    pid2, _ = lifecycle(system, spec, chain, stop_after="VERIFIED", goal_target=GOAL)
    c2 = unpack(system.registry.projects(pid2).criteria_packed, 10)
    assert c2[1] == 1 * 10_000 // 2  # 1 of 2 reports on time
    assert c2[2] == (1 + 0) * 10_000 // (1 + 1)  # 1 of 2 projects met plan


def test_T3_15_verify_bad_amount(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    cert = account_of(system, system.registry.projects(pid).certifier)
    with ape.reverts("bad amount"):
        system.registry.verifyProject(pid, 100, 101, 1, h("v"), spec.scores, sender=cert)


def test_T3_16_verify_score_too_high(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    cert = account_of(system, system.registry.projects(pid).certifier)
    with ape.reverts("score > 10000"):
        system.registry.verifyProject(pid, 100, 90, 1, h("v"), [10_001, 0, 0, 0, 0], sender=cert)


# ---------------------------------------------------------------- approveIssuance


def test_T3_17_approve_conservation(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    p = system.registry.projects(pid)
    assert system.state(pid) == "ISSUED"
    assert p.ci_bps == ci_reference(system.weights, unpack(p.criteria_packed, 10))
    reward = system.credit.balanceOf(accts[spec.entity], pid)
    buf = system.credit.balanceOf(accts[BUFFER], pid)
    assert reward == spec.verified_t * p.ci_bps // 10_000
    assert reward + buf == spec.verified_t


def test_T3_18_approve_bad_state(system, spec, chain):
    pid, _ = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    with ape.reverts("bad state"):
        system.registry.approveIssuance(pid, sender=system.manager)


# ---------------------------------------------------------------- safeTransferFrom


def test_T3_19_transfer_valid(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    ent, buyer = accts[spec.entity], accts[ENT3]
    before = system.credit.balanceOf(ent, pid)
    system.credit.safeTransferFrom(ent, buyer, pid, 100, b"", sender=ent)
    assert system.credit.balanceOf(ent, pid) == before - 100
    assert system.credit.balanceOf(buyer, pid) == 100


def test_T3_20_transfer_from_buffer(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    with ape.reverts("buffer locked"):
        system.credit.safeTransferFrom(accts[BUFFER], accts[ENT3], pid, 1, b"", sender=accts[BUFFER])


# ---------------------------------------------------------------- retire


def test_T3_21_retire_valid(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    rx = system.credit.retire(pid, 400, 2027, h("claim"), sender=accts[spec.entity])
    ev = rx.decode_logs(system.credit.Retired)[0]
    assert (ev.amount, ev.year) == (400, 2027)
    assert system.credit.retired_for(accts[spec.entity], 2027) == 400


def test_T3_22_retire_more_than_balance(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    bal = system.credit.balanceOf(accts[spec.entity], pid)
    with ape.reverts("insufficient balance"):
        system.credit.retire(pid, bal + 1, 2027, h("claim"), sender=accts[spec.entity])


def test_T3_23_retire_zero(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    with ape.reverts("zero amount"):
        system.credit.retire(pid, 0, 2027, h("claim"), sender=accts[spec.entity])


# ---------------------------------------------------------------- certify


def test_T3_24_certify_valid(system, spec, chain, accts):
    spec.annual_t = GOAL + 300  # gap of 300 t
    pid = issued(system, spec, chain)
    system.credit.retire(pid, 300, 2027, h("claim"), sender=accts[spec.entity])
    rx = system.registry.certify(2027, sender=accts[spec.entity])
    ev = rx.decode_logs(system.registry.Certified)[0]
    assert (ev.gap, ev.retired) == (300, 300)


def test_T3_25_certify_gap_not_covered(system, spec, chain, accts):
    spec.annual_t = GOAL + 300
    pid = issued(system, spec, chain)
    system.credit.retire(pid, 299, 2027, h("claim"), sender=accts[spec.entity])
    with ape.reverts("gap not covered"):
        system.registry.certify(2027, sender=accts[spec.entity])


# ---------------------------------------------------------------- revoke


def test_T3_26_revoke_buffer_covers_spent(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    ent = accts[spec.entity]
    reward = system.registry.projects(pid).reward
    buffer_before = system.credit.balanceOf(accts[BUFFER], pid)
    system.credit.retire(pid, 100, 2027, h("claim"), sender=ent)
    rx = system.registry.revoke(pid, h("misreport"), sender=system.manager)
    ev = rx.decode_logs(system.registry.Revoked)[0]
    assert (ev.burned, ev.from_buffer) == (reward - 100, 100)
    assert system.state(pid) == "REVOKED"
    assert system.credit.balanceOf(ent, pid) == 0
    assert system.credit.balanceOf(accts[BUFFER], pid) == buffer_before - 100
    c = system.credit
    assert c.total_supply(pid) + c.retired(pid) + c.revoked(pid) == c.minted(pid)


def test_T3_27_revoke_non_manager(system, spec, chain, accts):
    pid = issued(system, spec, chain)
    with ape.reverts("access denied"):
        system.registry.revoke(pid, h("x"), sender=accts[CERT1])


def test_T3_28_revoke_twice(system, spec, chain):
    pid = issued(system, spec, chain)
    system.registry.revoke(pid, h("x"), sender=system.manager)
    with ape.reverts("bad state"):
        system.registry.revoke(pid, h("x"), sender=system.manager)


# ---------------------------------------------------------------- addCertifier / setAffiliation


def test_T3_29_add_certifier_and_affiliation(system, accts):
    reg = system.registry
    candidate = accts[ENT3]
    reg.grantRole(reg.CERTIFIER_ROLE(), candidate, sender=system.manager)
    reg.addCertifier(candidate, sender=system.manager)
    assert candidate.address in reg.getCertifiers()
    reg.setAffiliation(candidate, accts[ENT2], True, sender=system.manager)
    assert reg.affiliated(candidate, accts[ENT2])


def test_T3_30_add_certifier_without_role(system, accts):
    with ape.reverts("not certifier"):
        system.registry.addCertifier(accts[ENT3], sender=system.manager)
    with ape.reverts("not certifier"):
        system.registry.setAffiliation(accts[ENT3], accts[ENT1], True, sender=system.manager)


# ---------------------------------------------------------------- grantRole


def test_T3_31_grant_role_admin(system, accts):
    reg = system.registry
    newcomer = system.accounts[BUFFER]
    reg.grantRole(reg.ENTITY_ROLE(), newcomer, sender=system.manager)
    assert reg.hasRole(reg.ENTITY_ROLE(), newcomer)


def test_T3_32_grant_role_non_admin(system, accts):
    reg = system.registry
    with ape.reverts("access denied"):
        reg.grantRole(reg.ENTITY_ROLE(), accts[CERT1], sender=accts[ENT1])


# ---------------------------------------------------------------- revoked roles and unset weights


def test_T3_33_revoked_certifier_skipped_and_blocked(system, spec, chain, accts):
    reg = system.registry
    spec.entity = ENT2
    pid, _ = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    holder = account_of(system, reg.projects(pid).certifier)
    reg.revokeRole(reg.CERTIFIER_ROLE(), holder, sender=system.manager)
    # A revoked key can no longer verify a project it was assigned before revocation.
    with ape.reverts("role revoked"):
        reg.verifyProject(pid, spec.baseline_t, spec.verified_t, spec.annual_t, h("v"), spec.scores, sender=holder)
    # Rotation skips the revoked key for the next full cycle.
    assigned = []
    for i in range(4):
        spec.label = f"after-revoke{i}"
        p, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
        assigned.append(reg.projects(p).certifier)
    assert holder.address not in assigned


def test_T3_34_revoked_certifier_cannot_validate(system, spec, chain):
    reg = system.registry
    pid, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
    holder = account_of(system, reg.projects(pid).certifier)
    reg.revokeRole(reg.CERTIFIER_ROLE(), holder, sender=system.manager)
    with ape.reverts("role revoked"):
        reg.validate(pid, True, h("v"), sender=holder)


def test_T3_35_issuance_before_weights_reverts(project, accts, spec, chain):
    fresh = deploy_system(project, accts, set_weights=False)
    pid, _ = lifecycle(fresh, spec, chain, stop_after="VERIFIED", goal_target=GOAL)
    with ape.reverts("weights not set"):
        fresh.registry.approveIssuance(pid, sender=fresh.manager)
    assert not fresh.ci.locked()
    w = fresh.weights
    fresh.ci.setWeights(w.obj, w.subj, w.alpha, w.beta, sender=fresh.manager)
    fresh.registry.approveIssuance(pid, sender=fresh.manager)
    assert fresh.ci.locked()


def test_T3_36_reassign_after_revocation(system, spec, chain, accts):
    reg = system.registry
    spec.entity = ENT2
    # REPORTED project: the report is kept and a new certifier verifies it.
    pid, _ = lifecycle(system, spec, chain, stop_after="REPORTED", goal_target=GOAL)
    old = account_of(system, reg.projects(pid).certifier)
    with ape.reverts("bad state"):
        reg.assignCertifier(pid, sender=system.manager)  # holder still has the role
    reg.revokeRole(reg.CERTIFIER_ROLE(), old, sender=system.manager)
    reg.assignCertifier(pid, sender=system.manager)
    new = account_of(system, reg.projects(pid).certifier)
    assert new.address != old.address and system.state(pid) == "REPORTED"
    reg.verifyProject(pid, spec.baseline_t, spec.verified_t, spec.annual_t, h("v"), spec.scores, sender=new)
    reg.approveIssuance(pid, sender=system.manager)
    assert system.state(pid) == "ISSUED"
    # ASSIGNED project: stays ASSIGNED with a new certifier.
    spec.label = "assigned"
    pid2, _ = lifecycle(system, spec, chain, stop_after="ASSIGNED", goal_target=GOAL)
    holder = account_of(system, reg.projects(pid2).certifier)
    reg.revokeRole(reg.CERTIFIER_ROLE(), holder, sender=system.manager)
    reg.assignCertifier(pid2, sender=system.manager)
    assert system.state(pid2) == "ASSIGNED"
    assert reg.projects(pid2).certifier not in (old.address, holder.address)
    # VALIDATED project: stays VALIDATED and the entity can still report.
    spec.label = "validated"
    pid3, _ = lifecycle(system, spec, chain, stop_after="VALIDATED", goal_target=GOAL)
    v_holder = account_of(system, reg.projects(pid3).certifier)
    reg.revokeRole(reg.CERTIFIER_ROLE(), v_holder, sender=system.manager)
    reg.assignCertifier(pid3, sender=system.manager)
    assert system.state(pid3) == "VALIDATED"
    assert reg.hasRole(reg.CERTIFIER_ROLE(), reg.projects(pid3).certifier)
    reg.submitMonitoringReport(pid3, h("rep-validated"), spec.mask, sender=system.acct(spec.entity))
    assert system.state(pid3) == "REPORTED"
    # Closed projects cannot be reassigned.
    reg.revokeRole(reg.CERTIFIER_ROLE(), new, sender=system.manager)
    with ape.reverts("bad state"):
        reg.assignCertifier(pid, sender=system.manager)


def test_T3_37_unpacked_guard_and_lock_event(project, accts, spec, chain):
    fresh = deploy_system(project, accts, ci_name="CredibilityIndexUnpacked", set_weights=False)
    pid, _ = lifecycle(fresh, spec, chain, stop_after="VERIFIED", goal_target=GOAL)
    with ape.reverts("weights not set"):
        fresh.registry.approveIssuance(pid, sender=fresh.manager)
    w = fresh.weights
    fresh.ci.setWeights(w.obj, w.subj, w.alpha, w.beta, sender=fresh.manager)
    rx = fresh.registry.approveIssuance(pid, sender=fresh.manager)
    assert len(rx.decode_logs(fresh.ci.WeightsLocked)) == 1


def test_T3_38_preview_before_weights_reverts(project, accts):
    fresh = deploy_system(project, accts, set_weights=False)
    with ape.reverts("weights not set"):
        fresh.ci.previewIssuance([5000] * 10, 1000)
