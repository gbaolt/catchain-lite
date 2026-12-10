from catchain_chain.system import ci_reference, lifecycle, unpack


def test_happy_path_issues_credits(system, spec, chain):
    pid, rx = lifecycle(system, spec, chain, goal_target=11_000_000)
    assert system.state(pid) == "ISSUED"
    p = system.registry.projects(pid)
    criteria = unpack(p.criteria_packed, 10)
    assert criteria[:5] == [8498, 10000, 10000, 0, 8333]
    assert p.ci_bps == ci_reference(system.weights, criteria)
    reward = system.credit.balanceOf(system.acct(spec.entity), pid)
    buffer = system.credit.balanceOf(system.acct(10), pid)
    assert reward + buffer == spec.verified_t
    assert system.ci.locked()


def test_runtime_bytecode_below_eip170(project):
    for name in ("Registry", "CredibilityIndex", "CarbonCredit"):
        size = len(getattr(project, name).contract_type.get_runtime_bytecode())
        assert size < 24_576, (name, size)
