"""Off-chain analysis experiments T1-01, T2-01, T7-01, T7-02 and the T1-04 random baseline.

Usage: uv run python scripts/experiments/analysis_experiments.py {t1-01,t2-01,t7-01,t7-02,t1-04-random,all}

Every CSV is long format with the shared columns
scenario_id, hypothesis, method, config_id, seed, fold, metric, value, dataset, split,
git_commit, run_date, machine, followed by experiment-specific columns. No run is dropped.

Run `uv run python scripts/run_analysis.py` first so emissions_nyc.csv, weights.json and the
workloads exist.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import math
import platform
import subprocess
import sys
from collections import Counter
from pathlib import Path

import numpy as np

from catchain_analysis import ci, model
from catchain_analysis.common import DATASET_LABEL, REPO_ROOT, RESULTS_RAW_DIR, SCENARIOS_DIR, read_json
from catchain_analysis.step1_clean import LABEL_ACTUAL, LABEL_GOAL, LABEL_TOKENS, load_workbook, verify_hash
from catchain_analysis.step2_weights import (
    OBJECTIVE_KEYS,
    SUBJECTIVE_KEYS,
    consistency_ratio,
    pairwise_from_weights,
    perturb_judgment,
    principal_eigen,
)
from catchain_analysis.step3_simulate import load_actual
from catchain_analysis.workload import ACCOUNTS, draw_entities

BASE_COLUMNS = [
    "scenario_id",
    "hypothesis",
    "method",
    "config_id",
    "seed",
    "fold",
    "metric",
    "value",
    "dataset",
    "split",
    "git_commit",
    "run_date",
    "machine",
]


# Paths whose uncommitted changes mark a run "-dirty"; results/ and docs do not.
CODE_PATHS = ["apps", "packages", "scripts/experiments", "scripts/run_analysis.py", "uv.lock"]

def _git_commit() -> str:
    try:
        sha = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=REPO_ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
        dirty = subprocess.run(
            ["git", "status", "--porcelain", "--", *CODE_PATHS], cwd=REPO_ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"
    return sha + ("-dirty" if dirty else "")


META = {
    "dataset": DATASET_LABEL,
    "split": "n/a",
    "git_commit": _git_commit(),
    "run_date": dt.date.today().isoformat(),
    "machine": platform.platform(),
    "fold": "",
}


def _fmt(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return str(v)
    if isinstance(v, float):
        if math.isnan(v):
            return "nan"
        return repr(v)
    return v


def write_rows(name: str, rows: list[dict], extra: list[str]) -> Path:
    RESULTS_RAW_DIR.mkdir(parents=True, exist_ok=True)
    path = RESULTS_RAW_DIR / name
    cols = BASE_COLUMNS + extra
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, lineterminator="\n")
        w.writeheader()
        for r in rows:
            full = {**META, **r}
            w.writerow({c: _fmt(full.get(c, "")) for c in cols})
    print(f"wrote {path.relative_to(REPO_ROOT).as_posix()} ({len(rows)} rows)")
    return path


def rel_error(ours: float, sheet: float | None) -> float:
    if sheet is None:
        return float("nan")
    if sheet == 0:
        return 0.0 if ours == 0 else float("inf")
    return abs(ours - sheet) / abs(sheet)


# --- T1-01 --------------------------------------------------------------------------------------


def t1_01() -> None:
    verify_hash()
    wb = load_workbook()
    actual = load_actual()
    goals = model.goal_path(actual[2005])
    r = model.bau_rate(actual)
    bau = model.project_bau(actual, r)
    us = model.project_us(actual)

    comparisons = {
        # series: (ours by year, sheet by year, method)
        "bau_goal": (goals, wb.bau[LABEL_GOAL], "recompute_vs_bau_sheet"),
        "bau_emissions": (bau, wb.bau[LABEL_ACTUAL], "recompute_vs_bau_sheet"),
        "bau_tokens": ({y: model.tokens(bau[y], goals[y]) for y in model.YEARS}, wb.bau[LABEL_TOKENS], "recompute_max0_vs_bau_sheet"),
        "bau_tokens_abs": ({y: abs(bau[y] - goals[y]) for y in model.YEARS}, wb.bau[LABEL_TOKENS], "recompute_abs_vs_bau_sheet"),
        "bau_tokens_simresult": ({y: model.tokens(bau[y], goals[y]) for y in model.YEARS}, wb.sim_result_bau, "recompute_max0_vs_token_sheet"),
        "us_goal": (goals, wb.us[LABEL_GOAL], "recompute_vs_us_sheet"),
        "us_emissions": (us, wb.us[LABEL_ACTUAL], "recompute_vs_us_sheet"),
        "us_tokens": ({y: model.tokens(us[y], goals[y]) for y in model.YEARS}, wb.us[LABEL_TOKENS], "recompute_max0_vs_us_sheet"),
        "us_tokens_simresult": ({y: model.tokens(us[y], goals[y]) for y in model.YEARS}, wb.sim_result_us, "recompute_max0_vs_token_sheet"),
    }
    rows = []
    summary = []
    for series, (ours, sheet, method) in comparisons.items():
        errs = {}
        for year in range(2006, 2051):
            o, s = ours[year], sheet[year]
            e = rel_error(o, s)
            errs[year] = e
            base = {
                "scenario_id": "T1-01",
                "hypothesis": "H3",
                "method": method,
                "config_id": series,
                "seed": "",
                "series": series,
                "year": year,
            }
            rows.append({**base, "metric": "ours_t", "value": float(o)})
            rows.append({**base, "metric": "sheet_t", "value": None if s is None else float(s)})
            rows.append({**base, "metric": "abs_error_t", "value": float("nan") if s is None else abs(o - s)})
            rows.append({**base, "metric": "rel_error", "value": e})
        finite = {y: e for y, e in errs.items() if not math.isnan(e)}
        worst_year = max(finite, key=lambda y: finite[y])
        base = {"scenario_id": "T1-01", "hypothesis": "H3", "method": method, "config_id": series, "seed": "", "series": series}
        summary.append({**base, "metric": "max_rel_error", "value": finite[worst_year], "year": worst_year})
        summary.append({**base, "metric": "years_rel_error_gt_0.5pct", "value": sum(e > 0.005 for e in finite.values()), "year": ""})
        proj = {y: e for y, e in finite.items() if y >= 2024}
        if proj:
            wy = max(proj, key=lambda y: proj[y])
            summary.append({**base, "metric": "max_rel_error_2024_2050", "value": proj[wy], "year": wy})

    cross = model.first_crossing(us, goals)
    meta = {"scenario_id": "T1-01", "hypothesis": "H3", "seed": ""}
    summary += [
        {**meta, "method": "recompute", "config_id": "bau_rate", "series": "bau", "metric": "bau_rate", "value": r, "year": ""},
        {**meta, "method": "recompute", "config_id": "us_2050", "series": "us_aligned", "metric": "emissions_2050_t", "value": us[2050], "year": 2050},
        {**meta, "method": "recompute", "config_id": "us_2050", "series": "us_aligned", "metric": "goal_2050_t", "value": goals[2050], "year": 2050},
        {**meta, "method": "recompute", "config_id": "us_2050", "series": "us_aligned", "metric": "gap_2050_t", "value": us[2050] - goals[2050], "year": 2050},
        {**meta, "method": "recompute", "config_id": "us_crossing", "series": "us_aligned", "metric": "first_crossing_year", "value": "none" if cross is None else cross, "year": ""},
        {**meta, "method": "recompute", "config_id": "bau_2050", "series": "bau", "metric": "gap_2050_t", "value": bau[2050] - goals[2050], "year": 2050},
    ]
    sheet_cross = next((y for y in range(2024, 2051) if wb.us[LABEL_ACTUAL][y] <= goals[y]), None)
    summary.append({**meta, "method": "us_sheet", "config_id": "us_crossing", "series": "us_aligned_sheet", "metric": "first_crossing_year", "value": "none" if sheet_cross is None else sheet_cross, "year": ""})
    write_rows("T1-01_runs.csv", rows, ["series", "year"])
    write_rows("T1-01_summary.csv", summary, ["series", "year"])


# --- T2-01 --------------------------------------------------------------------------------------

PROFILES = {
    "low": ([6000, 5000, 4000, 0, 5000], [5000] * 5),
    "reference": ([8500, 8000, 7000, 0, 9000], [7500] * 5),
    "high": ([9500, 10000, 9000, 10000, 10000], [9000] * 5),
}


def renormalise(values: list[float], total: int = 10_000) -> list[int]:
    """Scale to `total` and round by largest remainder (ties to the lower index)."""
    s = sum(values)
    exact = [v * total / s for v in values]
    floors = [math.floor(x) for x in exact]
    rem = total - sum(floors)
    order = sorted(range(len(values)), key=lambda i: (-(exact[i] - floors[i]), i))
    for i in order[:rem]:
        floors[i] += 1
    return floors


def t2_settings(base: ci.Weights, crit: list[int], scores: list[int]):
    """Yield (config_id, group, weights, criteria, scores, extra) for every setting."""
    yield "base", "base", base, crit, scores, {}
    for a in (3000, 4000, 6000, 7000):
        yield f"alpha_{a}", "alpha", ci.Weights(base.objective, base.subjective, a, 10_000 - a), crit, scores, {}
    for gname, keys in (("objective", OBJECTIVE_KEYS), ("subjective", SUBJECTIVE_KEYS)):
        arr = list(base.objective if gname == "objective" else base.subjective)
        for k, key in enumerate(keys):
            for f in (0.8, 1.2):
                raw = [v * (f if i == k else 1.0) for i, v in enumerate(arr)]
                new = renormalise(raw)
                w = (
                    ci.Weights(tuple(new), base.subjective, base.alpha, base.beta)
                    if gname == "objective"
                    else ci.Weights(base.objective, tuple(new), base.alpha, base.beta)
                )
                yield f"w_{gname}_{key}_x{f}", f"weight_{gname}", w, crit, scores, {"group": gname, "index": k, "factor": f, "weights": new}
    for k, key in enumerate(SUBJECTIVE_KEYS):
        for d in (-2000, 2000):
            s2 = list(scores)
            s2[k] = min(10_000, max(0, s2[k] + d))
            yield f"score_{key}_{d:+d}", "subjective_score", base, crit, s2, {}
    for k, key in enumerate(OBJECTIVE_KEYS):
        for d in (-2000, 2000):
            c2 = list(crit)
            c2[k] = min(10_000, max(0, c2[k] + d))
            yield f"criterion_{key}_{d:+d}", "objective_criterion", base, c2, scores, {}
    c2 = list(crit)
    c2[3] = 10_000 if crit[3] == 0 else 0
    yield f"completeness_flip_{crit[3]}_to_{c2[3]}", "completeness_flip", base, c2, scores, {}


def ahp_cr(base_weights: list[int], k: int, factor: float) -> tuple[float, list[float]]:
    """CR after a single judgment change.

    Start from the consistent matrix a_ij = w_i / w_j (CR = 0), multiply the one judgment
    a_{k,k+1 mod n} by `factor` (keeping reciprocity), and return Saaty's CR and the
    eigenvector weights of the perturbed matrix.
    """
    m = pairwise_from_weights(base_weights)
    j = (k + 1) % len(base_weights)
    pm = perturb_judgment(m, k, j, factor)
    _, vec = principal_eigen(pm)
    return consistency_ratio(pm), [float(x) for x in vec]


def t2_01() -> None:
    base = ci.load_weights()
    rows = []
    for profile, (crit, scores) in PROFILES.items():
        ci_base = ci.compute_ci(crit, scores, base)
        for config_id, group, w, c2, s2, extra in t2_settings(base, crit, scores):
            ci_set = ci.compute_ci(c2, s2, w)
            common = {
                "scenario_id": "T2-01",
                "hypothesis": "H4",
                "method": "reference_ci",
                "config_id": config_id,
                "seed": "",
                "profile": profile,
                "factor_group": group,
                "alpha": w.alpha,
                "beta": w.beta,
                "w_obj": " ".join(map(str, w.objective)),
                "w_subj": " ".join(map(str, w.subjective)),
                "criteria": " ".join(map(str, c2)),
                "scores": " ".join(map(str, s2)),
            }
            rows.append({**common, "metric": "ci_base_bps", "value": ci_base})
            rows.append({**common, "metric": "ci_setting_bps", "value": ci_set})
            rows.append({**common, "metric": "delta_bps", "value": ci_set - ci_base})
            rows.append({**common, "metric": "ci_real_setting", "value": ci.ci_real(c2, s2, w)})
            if group.startswith("weight_"):
                arr = list(base.objective if extra["group"] == "objective" else base.subjective)
                cr, vec = ahp_cr(arr, extra["index"], extra["factor"])
                rows.append({**common, "metric": "ahp_cr", "value": cr})
                rows.append({**common, "metric": "ahp_cr_lt_0.10", "value": cr < 0.10})
    write_rows(
        "T2-01_sensitivity.csv",
        rows,
        ["profile", "factor_group", "alpha", "beta", "w_obj", "w_subj", "criteria", "scores"],
    )


# --- T7-01 --------------------------------------------------------------------------------------

WINDOWS = ((2005, 2023), (2005, 2019), (2010, 2023))
MC_SIGMA = 0.03


def t7_01() -> None:
    actual = load_actual()
    goals = model.goal_path(actual[2005])
    seeds = read_json(REPO_ROOT / "packages" / "params" / "seeds.json")
    rows = []
    for first, last in WINDOWS:
        r_raw = model.mean_reduction_rate(actual, first, last)
        r = round(r_raw, 4)
        path = model.project_bau(actual, r)
        cross = model.first_crossing(path, goals)
        common = {"scenario_id": "T7-01", "hypothesis": "H3", "method": "bau_window", "config_id": f"window_{first}_{last}", "seed": "", "window_start": first, "window_end": last}
        rows.append({**common, "metric": "rate_raw", "value": r_raw})
        rows.append({**common, "metric": "rate_rounded", "value": r})
        rows.append({**common, "metric": "emissions_2050_t", "value": path[2050]})
        rows.append({**common, "metric": "gap_2050_t", "value": path[2050] - goals[2050]})
        rows.append({**common, "metric": "first_crossing_year", "value": "none" if cross is None else cross})
    write_rows("T7-01_windows.csv", rows, ["window_start", "window_end"])

    mc = []
    start, count = seeds["monte_carlo_start"], seeds["monte_carlo_count"]
    for seed in range(start, start + count):
        rng = np.random.default_rng(seed)
        eps = float(rng.normal(0.0, MC_SIGMA))
        e_start = model.E2023 * (1 + eps)
        path = model.project_us(actual, start_2023=e_start)
        cross = model.first_crossing(path, goals)
        mc.append(
            {
                "scenario_id": "T7-01",
                "hypothesis": "H3",
                "method": "monte_carlo_us_start",
                "config_id": f"sigma_{MC_SIGMA}",
                "seed": seed,
                "metric": "gap_2050_t",
                "value": path[2050] - goals[2050],
                "eps": eps,
                "e2023_start_t": e_start,
                "crosses": cross is not None,
                "first_crossing_year": "" if cross is None else cross,
            }
        )
    write_rows("T7-01_montecarlo.csv", mc, ["eps", "e2023_start_t", "crosses", "first_crossing_year"])


# --- T7-02 --------------------------------------------------------------------------------------


def t7_02() -> None:
    w = ci.load_weights()
    wl = read_json(SCENARIOS_DIR / "workload_N1000.json")
    targets = {(g["entity"], g["year"]): g["target_t"] for g in wl["goals"]}
    rows = []

    def outcome(p, verified, disclosed, scores):
        crit = ci.single_project_criteria(
            verified_t=verified,
            baseline_t=p["baseline_t"],
            expected_t=p["expected_t"],
            on_time=p["on_time"],
            annual_t=p["annual_t"],
            target_t=targets[(p["entity"], p["year"])],
            disclosed=disclosed,
        )
        return ci.evaluate(crit, scores, verified, w)

    for p in wl["projects"]:
        honest = outcome(p, p["verified_t"], p["disclosed"], p["scores"])
        attacks = {
            "gamed_entity_all_disclosed": outcome(p, p["verified_t"], 6, p["scores"]),
            "gamed_certifier_full_verify_max_scores": outcome(p, p["baseline_t"], p["disclosed"], [10_000] * 5),
        }
        for attack, g in attacks.items():
            common = {
                "scenario_id": "T7-02",
                "hypothesis": "exploratory",
                "method": attack,
                "config_id": "workload_N1000",
                "seed": wl["seed"],
                "project_id": p["id"],
                "entity": p["entity"],
                "honest_ci_bps": honest.ci,
                "honest_reward_t": honest.reward,
                "gamed_ci_bps": g.ci,
                "gamed_reward_t": g.reward,
            }
            gain_pct = float("nan") if honest.reward == 0 else (g.reward - honest.reward) / honest.reward * 100
            rows.append({**common, "metric": "ci_gain_bps", "value": g.ci - honest.ci})
            rows.append({**common, "metric": "reward_gain_pct", "value": gain_pct})
            rows.append({**common, "metric": "reward_gain_t", "value": g.reward - honest.reward})
    write_rows(
        "T7-02_gaming.csv",
        rows,
        ["project_id", "entity", "honest_ci_bps", "honest_reward_t", "gamed_ci_bps", "gamed_reward_t"],
    )


# --- T1-04 random baseline -------------------------------------------------------------------

T1_04_SEEDS = (355, 356, 357)
T1_04_N = 1000


def round_robin(entities: list[int], certs: list[int], affiliated: set[tuple[int, int]]) -> list[int]:
    """Python reference of Registry.assignCertifier (ARCHITECTURE.md section 3)."""
    ptr = 0
    out = []
    for entity in entities:
        for k in range(16):
            c = certs[(ptr + k) % len(certs)]
            if c != entity and (c, entity) not in affiliated:
                out.append(c)
                ptr = (ptr + k + 1) % len(certs)
                break
        else:
            raise RuntimeError("no eligible certifier")
    return out


def t1_04_random() -> None:
    certs = list(ACCOUNTS["certifiers"])
    affiliated = {tuple(a) for a in ACCOUNTS["affiliations"]}
    rows = []
    for seed in T1_04_SEEDS:
        rng = np.random.default_rng(seed)
        entities = draw_entities(rng, T1_04_N)
        random_assign = [certs[i] for i in rng.integers(0, len(certs), size=T1_04_N)]
        rr_assign = round_robin(entities, certs, affiliated)
        for method, assign in (("random", random_assign), ("round_robin_python", rr_assign)):
            conflicts = sum((c, e) in affiliated or c == e for c, e in zip(assign, entities, strict=True))
            counts = Counter(assign)
            non_aff = [counts.get(c, 0) for c in certs if not any(c == a for a, _ in affiliated)]
            common = {"scenario_id": "T1-04", "hypothesis": "H2", "method": method, "config_id": f"n{T1_04_N}", "seed": seed, "certifier": ""}
            rows.append({**common, "metric": "conflicts", "value": conflicts})
            rows.append({**common, "metric": "ent1_projects", "value": sum(e == 5 for e in entities)})
            rows.append({**common, "metric": "non_affiliated_spread", "value": max(non_aff) - min(non_aff)})
            for c in certs:
                rows.append({**common, "certifier": c, "metric": "assigned_count", "value": counts.get(c, 0)})
            if method == "round_robin_python":
                rows.append({**common, "metric": "assignment_sequence", "value": " ".join(map(str, assign))})
    write_rows("T1-04_random_baseline.csv", rows, ["certifier"])


COMMANDS = {"t1-01": t1_01, "t2-01": t2_01, "t7-01": t7_01, "t7-02": t7_02, "t1-04-random": t1_04_random}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=[*COMMANDS, "all"])
    args = parser.parse_args(argv)
    for name, fn in COMMANDS.items():
        if args.command in (name, "all"):
            fn()
    return 0


if __name__ == "__main__":
    sys.exit(main())
