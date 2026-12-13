from __future__ import annotations

import csv
import importlib.util

import pytest

from catchain_analysis import ci, model, step1_clean, step2_weights, step3_simulate, workload
from catchain_analysis.common import EMISSIONS_CSV, REPO_ROOT, SCENARIOS_DIR, read_json


@pytest.fixture(scope="session")
def outputs():
    spec = importlib.util.spec_from_file_location("run_analysis", REPO_ROOT / "scripts" / "run_analysis.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    first = mod.run()
    second = mod.run()
    return first, second


def test_determinism(outputs):
    first, second = outputs
    assert first == second
    assert len(first) == 10


def test_emissions_csv_shape(outputs):
    with EMISSIONS_CSV.open(newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 322
    assert {r["series"] for r in rows} == set(step1_clean.SERIES)
    actual = {int(r["year"]): float(r["value_t"]) for r in rows if r["series"] == "actual"}
    assert actual[2005] == 16_210_000
    assert actual[2023] == 12_590_000
    empty = [(r["year"], r["series"]) for r in rows if r["value_t"] == ""]
    assert sorted(empty) == [("2005", "bau_tokens"), ("2005", "us_tokens")]
    observed = {int(r["year"]) for r in rows if r["series"] == "actual" and r["observed"] == "True"}
    assert observed == set(range(2005, 2024))


def test_hash_mismatch_aborts(tmp_path):
    bad = tmp_path / "x.xlsx"
    bad.write_bytes(b"not the workbook")
    with pytest.raises(step1_clean.WorkbookHashError):
        step1_clean.verify_hash(bad)


def test_weights_json(outputs):
    w = read_json(REPO_ROOT / "packages" / "params" / "weights.json")
    assert sum(w["objective_array"]) == 10_000
    assert sum(w["subjective_array"]) == 10_000
    assert w["objective_array"] == [3910, 1640, 2140, 1270, 1040]
    assert w["subjective_array"] == [2450, 1370, 1340, 1590, 3250]
    packed = int(w["packed_int"])
    assert hex(packed) == w["packed_hex"]
    obj, subj, a, b = step2_weights.unpack(packed)
    assert (obj, subj, a, b) == (w["objective_array"], w["subjective_array"], 5000, 5000)
    assert packed == sum(v * 2 ** (16 * k) for k, v in enumerate([*obj, *subj, a, b]))


def test_weights_sum_9999_raises():
    with pytest.raises(ValueError):
        step2_weights.pack([3910, 1640, 2140, 1270, 1039], [2450, 1370, 1340, 1590, 3250], 5000, 5000)
    groups = step2_weights.read_weights_csv()
    groups["subjective"]["long_term"] = 0.3249
    with pytest.raises(ValueError):
        step2_weights.build_weights(groups)


def test_ahp_consistency():
    m = step2_weights.pairwise_from_weights([3910, 1640, 2140, 1270, 1040])
    assert step2_weights.consistency_ratio(m) == pytest.approx(0.0, abs=1e-9)
    pm = step2_weights.perturb_judgment(m, 0, 1, 1.2)
    assert 0 < step2_weights.consistency_ratio(pm) < 0.10


def test_bau_matches_sheet_within_half_percent():
    wb = step1_clean.load_workbook()
    actual = step3_simulate.load_actual()
    assert model.bau_rate(actual) == 0.0113
    goals = model.goal_path()
    bau = model.project_bau(actual, 0.0113)
    for y in range(2006, 2051):
        assert abs(bau[y] - wb.bau[step1_clean.LABEL_ACTUAL][y]) / wb.bau[step1_clean.LABEL_ACTUAL][y] < 0.005
        assert abs(goals[y] - wb.bau[step1_clean.LABEL_GOAL][y]) / wb.bau[step1_clean.LABEL_GOAL][y] < 0.005


def test_us_2050_gap_and_no_crossing(outputs):
    us = read_json(SCENARIOS_DIR / "us_aligned.json")
    assert len(us) == 46
    last = us[-1]
    assert last["year"] == 2050
    assert abs(last["gap_t"] - 290_288) <= 1
    assert round(last["emissions_t"]) == 3_530_992
    assert round(last["goal_t"]) == 3_240_703
    assert all(row["gap_t"] > 0 for row in us if row["year"] >= 2024)


def test_workload_invariants(outputs):
    for n in workload.SIZES:
        wl = read_json(SCENARIOS_DIR / f"workload_N{n}.json")
        assert wl["seed"] == 355 and wl["n"] == n and len(wl["projects"]) == n
        assert [p["id"] for p in wl["projects"]] == list(range(1, n + 1))
        for p in wl["projects"]:
            assert 500 <= p["expected_t"] <= 5000
            assert 0 < p["verified_t"] <= p["baseline_t"]
            assert p["baseline_t"] >= p["expected_t"]
            assert bin(p["mask"]).count("1") == p["disclosed"]
            assert 0 <= p["mask"] < 64
            assert len(p["scores"]) == 5 and all(5000 <= s <= 10000 for s in p["scores"])
            assert p["entity"] in range(5, 10) and 2027 <= p["year"] <= 2030
            assert p["pdd_hash"].startswith("0x") and len(p["pdd_hash"]) == 66


def test_ci_worked_example():
    criteria = [8498, 8000, 7000, 0, 8333]
    scores = [8000, 9000, 7500, 8500, 9000]
    res = ci.evaluate(criteria, scores, 2150)
    assert res.O == 69_993_500
    assert res.S == 84_745_000
    assert res.ci == 7736
    assert (res.reward, res.buffer) == (1663, 487)
    assert abs(ci.ci_real(criteria, scores) - res.ci) < 1
