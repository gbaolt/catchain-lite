"""Offline audit of #11-13. Run with python -B scripts/results/final_nyc.py."""

import csv
import hashlib
import json
import math
import runpy
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "results/final/nyc"
MODEL = ROOT / "apps/analysis/src/catchain_analysis/model.py"
RAW = ROOT / "results/raw"
inputs = {}


def read(path):
    data = path.read_bytes().replace(b"\r\n", b"\n")
    inputs[path.relative_to(ROOT).as_posix()] = hashlib.sha256(data).hexdigest()
    return data.decode("utf-8")


def rows(path):
    return list(csv.DictReader(read(path).splitlines()))


def check(actual, expected):
    if not math.isclose(actual, expected, rel_tol=1e-13, abs_tol=1e-7):
        raise ValueError(f"{actual} != {expected}")


def observations(pairs):
    values = {}
    for year, tonnes in pairs:
        if year in values or tonnes <= 0:
            raise ValueError(f"Invalid observation for {year}")
        values[year] = tonnes
    return values


def history(series):
    if sorted(series) != list(range(2005, 2024)):
        raise ValueError("Need 19 observations")
    ratio = series[2023] / series[2005]
    annual = [(series[y-1] - series[y]) / series[y-1] for y in range(2006, 2024)]
    check(math.prod(1 - r for r in annual), ratio)
    return dict(start_t=series[2005], end_t=series[2023], decline_pct=100*(1-ratio),
                reduction_cagr_pct=100*(1-ratio**(1/18)),
                arithmetic_reduction_pct=100*statistics.mean(annual))


def threshold(model, actual):
    start = actual[2023]
    goal = model["goal"](2050, actual[2005])
    a, b = model["US_RATE_TO_2030"], model["US_RATE_AFTER_2030"]

    def endpoint(d):
        return start * (1-a-d)**7 * (1-b-d)**20

    summary = {r["metric"]: float(r["value"]) for r in rows(RAW / "T1-01_summary.csv")
               if r["config_id"] == "us_2050"}
    check(goal, summary["goal_2050_t"])
    check(endpoint(0), summary["emissions_2050_t"])
    check(endpoint(0)-goal, summary["gap_2050_t"])
    # Both retention factors decrease strictly on this bracket.
    lo, hi = 0.0, 0.1
    if not endpoint(lo) > goal > endpoint(hi):
        raise ValueError("Root outside bracket")
    for _ in range(60):
        d = (lo+hi)/2
        if endpoint(d) > goal:
            lo = d
        else:
            hi = d
    constant = 1-(goal/start)**(1/27)
    check(start*(1-constant)**27, goal)
    check(endpoint(d), goal)
    value = start
    for year in range(2024, 2051):
        value *= 1 - ((a if year <= 2030 else b) + d)
    check(value, goal)
    return dict(**summary, increment_pp=100*d, reduction_2024_2030_pct=100*(a+d),
                reduction_2031_2050_pct=100*(b+d), constant_pct=100*constant,
                substituted_t=endpoint(d), residual_t=endpoint(d)-goal)


def draws(model, actual):
    seeds = json.loads(read(ROOT / "packages/params/seeds.json"))
    mc = rows(RAW / "T7-01_montecarlo.csv")
    first = seeds["monte_carlo_start"]
    if sorted(int(r["seed"]) for r in mc) != list(range(first, first+seeds["monte_carlo_count"])):
        raise ValueError("Incomplete or duplicate seeds")
    goals = model["goal_path"](actual[2005])
    errors, gaps, crossings = [], [], {}
    for r in mc:
        if (r["metric"], r["config_id"]) != ("gap_2050_t", "sigma_0.03"):
            raise ValueError(r)
        eps, gap = float(r["eps"]), float(r["value"])
        start = actual[2023]*(1+eps)
        check(start, float(r["e2023_start_t"]))
        path = model["project_us"](actual, start)
        check(path[2050]-goals[2050], gap)
        cross = model["first_crossing"](path, goals)
        if (str(cross is not None), str(cross or "")) != (r["crosses"], r["first_crossing_year"]):
            raise ValueError(r)
        if cross:
            crossings[r["seed"]] = cross
        errors.append(eps)
        gaps.append(gap)
    q = statistics.quantiles(gaps, n=200, method="inclusive")
    stats = dict(n=len(mc), mean=statistics.mean(gaps), sd=statistics.stdev(gaps),
                 p2_5=q[4], p50=q[99], p97_5=q[194], crossings=len(crossings))
    table = next(r for r in rows(ROOT / "results/processed/Tab_T7_robustness.csv")
                 if r["item"] == "mc_gap_2050_t")
    for key, value in stats.items():
        check(value, float(table[key]))
    return dict(gap_t=stats, first_crossing_by_seed=crossings, eps_mean=statistics.mean(errors),
                eps_sample_sd=statistics.stdev(errors), outside_3pct=sum(abs(e) > .03 for e in errors))


def main():
    inputs.clear()
    for path in [MODEL, ROOT / "results/DEVIATIONS.md", ROOT / "apps/analysis/data_issues.md",
                 ROOT / "scripts/experiments/analysis_experiments.py",
                 OUT / "excerpts.txt"]:
        read(path)
    model = runpy.run_path(str(MODEL))
    actual = observations((int(r["year"]), int(r["value_t"])) for r in rows(ROOT / "apps/analysis/data/emissions_nyc.csv")
              if r["series"] == "actual" and r["observed"] == "True")
    city = observations((int(r[""]), round(float(r["Transportation"]) * 1e6)) for r in rows(OUT / "comptroller.csv")
            if 2005 <= int(r[""]) <= 2023)
    check(actual[2005], model["E0"])
    check(actual[2023], model["E2023"])
    for r in rows(RAW / "T1-01_runs.csv"):
        if r["series"] == "bau_emissions" and r["metric"] == "sheet_t" and int(r["year"]) <= 2023:
            check(actual[int(r["year"])], float(r["value"]))
    window = {r["metric"]: float(r["value"]) for r in rows(RAW / "T7-01_windows.csv")
              if r["config_id"] == "window_2005_2023" and r["metric"].startswith("rate_")}
    check(model["mean_reduction_rate"](actual, 2005, 2023), window["rate_raw"])
    check(model["bau_rate"](actual), window["rate_rounded"])
    sheet, dashboard = history(actual), history(city)
    check(sheet["arithmetic_reduction_pct"], window["rate_raw"]*100)
    report = dict(break_even=threshold(model, actual), workbook=sheet, comptroller=dashboard,
                  bau=window, survey_approx_reduction_cagr_pct=100*(1-.78**(1/18)),
                  workbook_minus_comptroller_t={y: actual[y]-city[y] for y in actual},
                  archived_t7=draws(model, actual), sha256=inputs)
    (OUT / "audit.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
