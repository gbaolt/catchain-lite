"""Build every results table from results/raw/ (never edited by hand).

Each table is written three ways:
  results/processed/<stem>.csv   numeric summary (full precision)
  results/tables/<stem>.csv      the formatted table as it appears in the paper
  results/tables/<stem>.tex      a booktabs tabular fragment for \\input in LaTeX

Run: uv run python scripts/results/tables.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "results" / "raw"
PROC = ROOT / "results" / "processed"
TAB = ROOT / "results" / "tables"

# Two-sided 97.5% Student t quantiles for df = 1..30; the normal value above that.
_T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145,
         2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048,
         2.045, 2.042]


def t975(df: int) -> float:
    if df < 1:
        return math.nan
    if df <= 30:
        return _T975[df - 1]
    return 1.960 + 2.4 / df  # within 0.002 of the exact quantile for df > 30


def summ(x) -> dict:
    """n, mean, SD, 95% t-interval of a sample."""
    x = np.asarray(pd.to_numeric(pd.Series(x), errors="coerce").dropna(), dtype=float)
    n = len(x)
    if n == 0:
        return dict(n=0, mean=math.nan, sd=math.nan, ci_low=math.nan, ci_high=math.nan)
    m = float(x.mean())
    sd = float(x.std(ddof=1)) if n > 1 else 0.0
    h = t975(n - 1) * sd / math.sqrt(n) if n > 1 else math.nan
    return dict(n=n, mean=m, sd=sd, ci_low=m - h, ci_high=m + h)


def pm(m: float, sd: float, nd: int = 0) -> str:
    return f"{m:,.{nd}f} ± {sd:,.{nd}f}"


_TEX = [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("_", r"\_"), ("#", r"\#"),
        ("±", r"$\pm$"), ("≤", r"$\le$"), ("≥", r"$\ge$"), ("×", r"$\times$"), ("Δ", r"$\Delta$"),
        ("→", r"$\to$"), ("−", "$-$"), ("≠", r"$\neq$"), ("≈", r"$\approx$"), ("↔", r"$\leftrightarrow$"),
        ("α", r"$\alpha$"), ("·", r"$\cdot$")]


def tex_escape(s: str) -> str:
    """Escape text for LaTeX; segments already inside $...$ are left as math."""
    parts = str(s).split("$")
    for i in range(0, len(parts), 2):
        for a, b in _TEX:
            parts[i] = parts[i].replace(a, b)
    return "$".join(parts)


def emit(stem: str, numeric: pd.DataFrame | None, display: pd.DataFrame, align: str | None = None) -> None:
    PROC.mkdir(parents=True, exist_ok=True)
    TAB.mkdir(parents=True, exist_ok=True)
    if numeric is not None:
        numeric.to_csv(PROC / f"{stem}.csv", index=False)
    display.to_csv(TAB / f"{stem}.csv", index=False)
    align = align or ("l" + "r" * (display.shape[1] - 1))
    lines = [rf"\begin{{tabular}}{{{align}}}", r"\toprule",
             " & ".join(tex_escape(c) for c in display.columns) + r" \\", r"\midrule"]
    for _, row in display.iterrows():
        cells = [tex_escape(v) for v in row.tolist()]
        if str(row.iloc[0]).startswith("Total") or (stem == "Tab_T5-03_lifecycle" and row.iloc[0] == "retire_overwrite"):
            lines.append(r"\midrule")
        lines.append(" & ".join(cells) + r" \\")
    lines += [r"\bottomrule", r"\end{tabular}"]
    (TAB / f"{stem}.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"table {stem} ({len(display)} rows)")


def read(name: str) -> pd.DataFrame | None:
    p = RAW / name
    return pd.read_csv(p) if p.is_file() else None


VERDICTS: dict[str, dict] = {}


# ------------------------------------------------------------------ T1-01 reproduction


def t1_01() -> None:
    s = read("T1-01_summary.csv")
    runs = read("T1-01_runs.csv")
    if s is None:
        return
    series = [
        ("bau_goal", "BAU goal $G_t$", "recompute vs BAU sheet"),
        ("bau_emissions", "BAU emissions $E_t$", "recompute vs BAU sheet"),
        ("bau_tokens", "BAU tokens, max(0,·)", "recompute vs BAU sheet"),
        ("bau_tokens_abs", "BAU tokens, |·| as in sheet", "recompute vs BAU sheet"),
        ("us_goal", "US goal $G_t$", "recompute vs US sheet"),
        ("us_emissions", "US emissions $E_t$", "recompute vs US sheet"),
        ("us_tokens", "US tokens, max(0,·)", "recompute vs US sheet"),
    ]
    num, disp = [], []
    for cfg, label, _ in series:
        g = s[s.config_id == cfg].set_index("metric")["value"]
        years = int(runs[(runs.config_id == cfg) & (runs.metric == "rel_error")].shape[0])
        mre = float(g["max_rel_error"])
        n_bad = int(float(g["years_rel_error_gt_0.5pct"]))
        num.append(dict(series=cfg, years=years, max_rel_error=mre, years_gt_0_5pct=n_bad,
                        max_rel_error_2024_2050=float(g["max_rel_error_2024_2050"])))
        disp.append({"Series": label, "Years": years, "Max. rel. error": f"{mre:.1e}" if mre < 1e-3 else f"{mre:.1%}",
                     "Years > 0.5%": n_bad})
    emit("Tab_T1-01_reproduction", pd.DataFrame(num), pd.DataFrame(disp))
    key = s[s.method.isin(["recompute", "us_sheet"])][["method", "config_id", "metric", "value"]]
    key.to_csv(PROC / "T1-01_key_values.csv", index=False)
    kv = {(r.config_id, r.metric): r.value for r in key.itertuples()}
    bau_err = max(n["max_rel_error"] for n in num if n["series"] in ("bau_goal", "bau_emissions"))
    gap = float(kv[("us_2050", "gap_2050_t")])
    VERDICTS["H3a"] = dict(bau_ok=bau_err < 0.005, bau_err=bau_err, gap=gap)


# ------------------------------------------------------------------ T1-02 misuse


RANK = {"blocked": 3, "detected": 2, "not_applicable": 1, "not_blocked": 0, "undetected": 0}
CASE_LABEL = {
    "T4-01": "Unauthorised verification", "T4-02": "Double issuance", "T4-03": "Over-retire / buffer transfer",
    "T4-04": "Lower a published goal", "T4-05": "Out-of-range inputs", "T4-06": "Conflict of interest",
    "T4-07": "Replay", "T4-08": "Leaked certifier key", "T4-09": "Undeclared collusion",
    "T4-10": "Deleted off-chain PDD", "T4-11": "Re-entrancy", "T4-12": "Weights changed after issuance",
    "A1": "Admin edits a goal (no log)", "A2": "Admin rewrites goal and log",
}


def _weakest(outcomes) -> str:
    return min(outcomes, key=lambda o: RANK.get(o, 0))


def _strongest(outcomes) -> str:
    return max(outcomes, key=lambda o: RANK.get(o, 0))


def t1_02() -> None:
    ch, db = read("T1-02_chain.csv"), read("T1-02_db.csv")
    if ch is None or db is None:
        return
    db["anchor"] = db["case"].str.contains("anchor|reconciliation", regex=True) & ~db["case"].str.contains("no anchor")
    rows, num = [], []
    for tid in CASE_LABEL:
        c = ch[ch.test_id == tid]
        d = db[db.test_id == tid]
        c_out = _weakest(c.outcome) if len(c) else "n/a"
        d_plain = _weakest(d[~d.anchor].outcome) if len(d[~d.anchor]) else "n/a"
        # The anchor column improves on the plain column only through rows that ran an anchor check.
        d_best = _strongest(d[d.anchor].outcome) if d.anchor.any() else d_plain
        num.append(dict(test_id=tid, contracts=c_out, db=d_plain, db_with_anchor=d_best,
                        db_attempts=len(d), contract_reason=c.revert_reason.iloc[0] if len(c) else ""))
        rows.append({"Case": f"{tid} {CASE_LABEL[tid]}", "Contracts": c_out.replace("_", " "),
                     "PostgreSQL": d_plain.replace("_", " "), "PostgreSQL + anchor": d_best.replace("_", " ")})
    n = pd.DataFrame(num)
    t4 = n[n.test_id.str.startswith("T4")]
    prevented = lambda col, df: int(df[col].isin(["blocked", "detected"]).sum())  # noqa: E731
    rows.append({"Case": "Total blocked or detected (12 T4 cases)", "Contracts": prevented("contracts", t4),
                 "PostgreSQL": prevented("db", t4), "PostgreSQL + anchor": prevented("db_with_anchor", t4)})
    rows.append({"Case": "Total A1, A2 blocked or detected", "Contracts": prevented("contracts", n[~n.test_id.str.startswith("T4")]),
                 "PostgreSQL": prevented("db", n[~n.test_id.str.startswith("T4")]),
                 "PostgreSQL + anchor": prevented("db_with_anchor", n[~n.test_id.str.startswith("T4")])})
    emit("Tab_T1-02_misuse", n, pd.DataFrame(rows), "lrrr")
    c_blocked = set(n[n.contracts.isin(["blocked", "detected"])].test_id)
    db_missed = sorted(t for t in c_blocked if n.set_index("test_id").loc[t, "db"] not in ("blocked", "detected"))
    VERDICTS["H1"] = dict(contracts_t4=prevented("contracts", t4),
                          contracts_a=sorted(n[(~n.test_id.str.startswith("T4")) & n.contracts.isin(["blocked"])].test_id),
                          db_missed=db_missed, chain_rows=len(ch), db_rows=len(db))


# ------------------------------------------------------------------ T2-02 / T2-03 ablation


def t2_02_03() -> None:
    ab, gas = read("T2-02_ablation.csv"), read("T2-03_gas.csv")
    rows, num = [], []
    if ab is not None:
        cases = ab[ab.test_id.str.startswith("T4")]
        for build, label in [("Registry", "Full design"), ("RegistryB1", "B1: any certifier may verify"),
                             ("RegistryB2", "B2: self-reported TIME, TRAN")]:
            g = cases[cases.build == build]
            blocked = int(g.outcome.isin(["blocked", "detected"]).sum())
            t401 = g[g.test_id == "T4-01"].outcome.iloc[0] if len(g[g.test_id == "T4-01"]) else "n/a"
            gm = ab[(ab.test_id == "B2-gaming") & (ab.build == build)]
            ci = int(gm.metric_value.iloc[0]) if len(gm) else None
            na = int((g.outcome == "not_applicable").sum())
            num.append(dict(build=build, t4_blocked=blocked, t4_cases=len(g), not_applicable=na, t4_01=t401, gaming_ci_bps=ci))
            rows.append({"Build": label, "T4 blocked or detected": f"{blocked}/{len(g) - na}",
                         "T4-01 outcome": t401.replace("_", " "),
                         "CI of late, undisclosed report (bps)": "--" if ci is None else f"{ci:,}"})
    gas_row = {}
    if gas is not None:
        for build, g in gas.groupby("build"):
            s = summ(g.gas_used)
            gas_row[build] = s
            num.append(dict(build=f"{build} approveIssuance gas", **s))
    emit("Tab_T2-02_ablation", pd.DataFrame(num), pd.DataFrame(rows), "lrrr")
    if gas_row:
        p, u = gas_row.get("CredibilityIndex"), gas_row.get("CredibilityIndexUnpacked")
        disp = pd.DataFrame([
            {"Weights storage": "Packed, 1 slot (I2)", "n": p["n"], "approveIssuance gas": pm(p["mean"], p["sd"])},
            {"Weights storage": "Unpacked, 12 slots", "n": u["n"], "approveIssuance gas": pm(u["mean"], u["sd"])},
            {"Weights storage": "Saving per issuance", "n": "", "approveIssuance gas": f"{u['mean'] - p['mean']:,.0f}"},
        ])
        emit("Tab_T2-03_packing", None, disp, "lrr")
        VERDICTS["H5_packing"] = u["mean"] - p["mean"]


# ------------------------------------------------------------------ T1-03 CI error


def t1_03() -> None:
    d = read("T1-03_ci_error.csv")
    if d is None:
        return
    err = d.abs_error_bps.astype(float)
    viol_range = int((~d.in_range.astype(bool)).sum())
    viol_cons = int((~d.conserved.astype(bool)).sum())
    mism = int((~d.matches_python.astype(bool)).sum())
    num = pd.DataFrame([dict(n=len(d), mean_abs_error=err.mean(), sd_abs_error=err.std(ddof=1), max_abs_error=err.max(),
                             range_violations=viol_range, conservation_violations=viol_cons, python_mismatch=mism)])
    disp = pd.DataFrame([
        {"Metric": "Inputs (4 edge + random)", "Value": f"{len(d):,}"},
        {"Metric": "|CI_int − CI_real| mean ± SD (bps)", "Value": pm(err.mean(), err.std(ddof=1), 3)},
        {"Metric": "|CI_int − CI_real| max (bps)", "Value": f"{err.max():.4f}"},
        {"Metric": "CI outside [0, 10000]", "Value": viol_range},
        {"Metric": "reward + buffer ≠ base", "Value": viol_cons},
        {"Metric": "contract ≠ Python reference", "Value": mism},
    ])
    emit("Tab_T1-03_ci_error", num, disp, "lr")
    VERDICTS["H7"] = dict(n=len(d), mean_err=float(err.mean()), sd_err=float(err.std(ddof=1)),
                          max_err=float(err.max()), violations=viol_range + viol_cons + mism)


# ------------------------------------------------------------------ T1-04 assignment


def t1_04() -> None:
    r, oc, asg = read("T1-04_random_baseline.csv"), read("T1-04_onchain.csv"), read("T1-04_assignments.csv")
    if r is None:
        return
    r = r.copy()
    r.loc[r.metric == "non_affiliated_spread", "metric"] = "spread_non_affiliated"
    frames = [r[r.metric.isin(["conflicts", "spread_non_affiliated"])][["method", "seed", "metric", "value"]]]
    if oc is not None:
        frames.append(oc[oc.metric.isin(["conflicts", "spread_non_affiliated"])][["method", "seed", "metric", "value"]])
    d = pd.concat(frames)
    d["value"] = d.value.astype(float)
    num, disp = [], []
    labels = {"random": "Random choice (baseline)", "round_robin_python": "Round-robin, Python model",
              "round_robin_onchain": "Round-robin, contract (I3)"}
    for meth, label in labels.items():
        g = d[d.method == meth]
        if g.empty:
            continue
        c = summ(g[g.metric == "conflicts"].value)
        s = summ(g[g.metric == "spread_non_affiliated"].value)
        per_seed = " / ".join(str(int(v)) for v in g[g.metric == "conflicts"].sort_values("seed").value)
        num.append(dict(method=meth, conflicts_mean=c["mean"], conflicts_sd=c["sd"], conflicts_ci_low=c["ci_low"],
                        conflicts_ci_high=c["ci_high"], spread_mean=s["mean"], spread_max=g[g.metric == "spread_non_affiliated"].value.max(), seeds=c["n"]))
        ci_txt = "--" if c["sd"] == 0 else f"[{c['ci_low']:.1f}, {c['ci_high']:.1f}]"
        disp.append({"Method": label, "Seeds": c["n"], "Conflicts (per seed)": per_seed,
                     "Mean ± SD": pm(c["mean"], c["sd"], 1), "95% CI": ci_txt,
                     "Spread C1–C3": int(g[g.metric == "spread_non_affiliated"].value.max())})
    emit("Tab_T1-04_assignment", pd.DataFrame(num), pd.DataFrame(disp), "lrrrrr")
    same = None
    if asg is not None:
        py = r[r.metric == "assignment_sequence"].set_index("seed")["value"]
        same = 0
        for seed, g in asg.groupby("seed"):
            seq = " ".join(str(x) for x in g.sort_values("k").certifier)
            same += int(str(py.get(seed, "")).strip() == seq)
        pd.DataFrame([dict(seeds_identical=same, seeds=asg.seed.nunique())]).to_csv(PROC / "T1-04_sequence_match.csv", index=False)
    rr = d[d.method == ("round_robin_onchain" if oc is not None else "round_robin_python")]
    rnd = d[(d.method == "random") & (d.metric == "conflicts")].value
    VERDICTS["H2"] = dict(conflicts=int(rr[rr.metric == "conflicts"].value.sum()),
                          spread=int(rr[rr.metric == "spread_non_affiliated"].value.max()),
                          random_mean=float(rnd.mean()), onchain=oc is not None, seq_match=same)


# ------------------------------------------------------------------ T2-01 sensitivity


def t2_01() -> None:
    d = read("T2-01_sensitivity.csv")
    if d is None:
        return
    delta = d[d.metric == "delta_bps"].copy()
    delta["absd"] = delta.value.astype(float).abs()
    groups = [("alpha", "α ∈ [0.3, 0.7]"), ("weight_objective", "Objective AHP weight ±20%"),
              ("weight_subjective", "Subjective AHP weight ±20%"), ("objective_criterion", "Objective criterion ±20%"),
              ("subjective_score", "Subjective score ±20%"), ("completeness_flip", "COMP flips 0 ↔ 10000")]
    base = d[(d.metric == "ci_base_bps") & (d.factor_group == "base")].set_index("profile")["value"]
    num, disp = [], []
    for fg, label in groups:
        g = delta[delta.factor_group == fg]
        per_profile = int(g.groupby("profile")["config_id"].nunique().max()) if len(g) else 0
        row = {"Factor (settings per profile)": f"{label} ({per_profile})"}
        for prof in ("low", "reference", "high"):
            v = g[g.profile == prof].absd
            row[f"{prof.capitalize()} (base {int(base.get(prof, 0)):,})"] = int(v.max()) if len(v) else "--"
            num.append(dict(factor_group=fg, profile=prof, max_abs_delta_bps=v.max() if len(v) else None,
                            mean_abs_delta_bps=v.mean() if len(v) else None, settings=len(v)))
        disp.append(row)
    cr = d[d.metric == "ahp_cr"].value.astype(float)
    chk = read("T2-01_onchain_check.csv")
    emit("Tab_T2-01_sensitivity", pd.DataFrame(num), pd.DataFrame(disp), "lrrr")
    weights = delta[delta.factor_group.isin(["weight_objective", "weight_subjective"])]
    subjective = weights[weights.factor_group == "weight_subjective"]
    VERDICTS["H4"] = dict(weight_max=float(weights.absd.max()), weight_n=len(weights),
                          subjective_max=float(subjective.absd.max()), cr_max=float(cr.max()),
                          onchain_match=None if chk is None else int(chk.match.astype(bool).sum()),
                          onchain_n=None if chk is None else len(chk), settings=int(d[d.metric == "delta_bps"].shape[0]))


# ------------------------------------------------------------------ T5-01 / T5-03 gas


FN_ORDER = ["setWeights", "addCertifier", "setAffiliation", "publishGoal", "registerProject", "assignCertifier",
            "validate", "submitMonitoringReport", "verifyProject", "approveIssuance", "safeTransferFrom",
            "retire", "certify", "revoke"]


LIFECYCLE = ["registerProject", "assignCertifier", "validate", "submitMonitoringReport",
             "verifyProject", "approveIssuance", "retire"]
WORKLOAD = ROOT / "packages/params/scenarios/workload_N10.json"


def gas_groups(g):
    """Keep the 16 Table B3 comparisons, separating repeated calls by recorded state."""
    for fn in FN_ORDER:
        calls = g[g.function == fn]
        if fn in ("retire", "safeTransferFrom"):
            for state, h in calls.groupby("state", sort=False):
                if fn == "retire":
                    label = "retire (new year)" if state == "new" else "retire_overwrite"
                else:
                    label = f"{fn} ({state})"
                yield label, h.estimated_gas.unique().item(), h
        elif not calls.empty:
            yield fn, calls.estimated_gas.unique().item(), calls


def lifecycle_trace(g, life):
    """Replay chain_experiments.py:326-380. Each preload reserves project IDs 1..N."""
    work = pd.DataFrame(json.loads(WORKLOAD.read_text())["projects"])
    keys = ["input_size", "call"]
    calls = g[g.function.isin(LIFECYCLE)].copy()
    # rec() strips the suffix, so recover the second retirement from state.
    repeat = (calls.function == "retire") & (calls.state == "overwrite")
    calls.loc[repeat, "function"] = "retire_overwrite"
    gas = calls.pivot(index=keys, columns="function", values="gas_used")
    states = calls.pivot(index=keys, columns="function", values="state")
    expected = pd.MultiIndex.from_product([sorted(g.input_size.unique()), work.index], names=keys)
    if not gas.index.equals(expected) or gas.isna().any().any():
        raise ValueError("Incomplete T5-01 project calls")
    i = gas.index.get_level_values("call")
    for fn, first in [("submitMonitoringReport", i < 4), ("approveIssuance", i == 0),
                      ("retire", True), ("retire_overwrite", False)]:
        if not (states[fn] == np.where(first, "new", "overwrite")).all():
            raise ValueError(f"Unexpected T5-01 state for {fn}")
    trace = gas[LIFECYCLE + ["retire_overwrite"]].astype(int).reset_index()
    trace["project_id"] = trace.input_size + trace.call + 1
    trace["sum_gas"] = trace[LIFECYCLE].sum(axis=1)
    ids = ["input_size", "project_id"]
    trace = trace.merge(life[ids + ["lifecycle_gas"]], on=ids, how="outer", validate="1:1")
    if not trace.sum_gas.eq(trace.lifecycle_gas).all():
        raise ValueError("T5-03 does not match the seven recorded calls")
    trace["report"] = np.where(trace.call < 4, "first", "later")
    trace["weights"] = np.where(trace.call == 0, "lock", "locked")
    trace["verified_t"] = trace.call.map(work.verified_t)
    trace["met"] = np.where(trace.verified_t >= trace.call.map(work.expected_t), "yes", "no")
    return trace


def lifecycle_table(trace):
    # Keep observed ranges within each branch, including small calldata differences.
    rows, display = [], []
    groups = list(trace.groupby(["report", "weights", "met"], sort=False))
    groups += [(("Mean", "all", "all"), trace), (("retire_overwrite", "-", "-"), trace)]
    for (report, weights, met), group in groups:
        separate = report == "retire_overwrite"
        year = "old" if separate else "new"
        column = "retire_overwrite" if separate else "sum_gas"
        row = {"Report or call": report, "Weights": weights, "Met": met, "Year": year}
        for n, values in group.groupby("input_size")[column]:
            lo, hi = values.min(), values.max()
            rows.append(dict(N=n, report=report, weights=weights, met=met, year=year,
                             n=len(values), minimum=lo, maximum=hi, mean=values.mean()))
            row["Count"] = len(values)
            row[f"N={n}"] = (f"{values.mean():,.0f}" if report == "Mean" else
                             f"{lo:,}" if lo == hi else f"{lo:,}--{hi:,}")
        display.append(row)
    emit("Tab_T5-03_lifecycle", pd.DataFrame(rows), pd.DataFrame(display))


def t5_01() -> None:
    g = read("T5-01_gas.csv")
    if g is None:
        return
    g = g[g.gas_used.notna()].copy()
    g["gas_used"] = g.gas_used.astype(float)
    num, disp = [], []
    sizes = sorted(g.input_size.unique())
    for label, est, h in gas_groups(g):
        s_all = summ(h.gas_used)
        by_n = {int(n): h[h.input_size == n].gas_used.mean() for n in sizes}
        n_lo, n_hi = by_n.get(10), by_n.get(1000)
        n_diff = (n_hi - n_lo) / n_lo if n_lo and n_hi else math.nan
        dev = (s_all["mean"] - est) / est
        num.append(dict(function=label, estimated=est, n=s_all["n"], mean=s_all["mean"], sd=s_all["sd"],
                        ci_low=s_all["ci_low"], ci_high=s_all["ci_high"], dev_vs_estimate=dev,
                        n10_vs_n1000=n_diff, **{f"mean_N{k}": v for k, v in by_n.items()}))
        disp.append({"Function": label, "Week 4 est.": f"{est / 1000:.0f}k", "Measured mean ± SD": pm(s_all["mean"], s_all["sd"]),
                     "n": s_all["n"], "Δ vs est.": f"{dev:+.0%}", "Within ±25%": "yes" if abs(dev) <= 0.25 else "no",
                     "N=10 → 1000": "--" if math.isnan(n_diff) else f"{n_diff:+.2%}"})
    n = pd.DataFrame(num)
    emit("Tab_T5-01_gas", n, pd.DataFrame(disp), "lrrrrrr")
    VERDICTS["H5"] = dict(within=int((n.dev_vs_estimate.abs() <= 0.25).sum()), total=len(n),
                          max_n_diff=float(n.n10_vs_n1000.abs().max()), max_ratio=float((n["mean"] / n["estimated"]).max()),
                          outside=n[n.dev_vs_estimate.abs() > 0.25][["function", "dev_vs_estimate"]].to_dict("records"))

    life = read("T5-03_lifecycle.csv")
    if life is not None:
        trace = lifecycle_trace(g, life)
        lifecycle_table(trace)
        VERDICTS["H5"]["lifecycle_max"] = float(trace.groupby("input_size").sum_gas.mean().max())


# ------------------------------------------------------------------ T5-02 latency


def t5_02() -> None:
    db = read("T5-02_db_latency.csv")
    chain = read("T5-02_latency.csv")
    num, disp = [], []
    if db is not None:
        db["ms"] = db.latency_s.astype(float) * 1000
        for fn, g in list(db.groupby("function", sort=False)) + [("all", db)]:
            s = summ(g.ms)
            q = g.ms.quantile([0.5, 0.95]).tolist()
            num.append(dict(system="postgresql", function=fn, median_ms=q[0], p95_ms=q[1], **s))
            disp.append({"System": "PostgreSQL 16 commit" if fn == "all" else "", "Function": fn.replace("_", " "),
                         "n": s["n"], "Median (ms)": f"{q[0]:.2f}", "p95 (ms)": f"{q[1]:.2f}", "Mean ± SD (ms)": pm(s["mean"], s["sd"], 2)})
    if chain is None:
        disp.append({"System": "Sepolia inclusion", "Function": "4 functions × 30 tx × 2 windows", "n": 0,
                     "Median (ms)": "not run", "p95 (ms)": "not run", "Mean ± SD (ms)": "not run"})
    emit("Tab_T5-02_latency", pd.DataFrame(num), pd.DataFrame(disp), "llrrrr")
    VERDICTS["H6"] = dict(db_median_ms=float(db.ms.median()) if db is not None else None, chain=chain is not None)


# ------------------------------------------------------------------ T6-01 end-to-end


def t6_01() -> None:
    d = read("T6-01_e2e.csv")
    if d is None:
        return
    checks = d[d.kind == "check"]
    stages = d[d.kind == "stage"]
    disp = []
    for name, g in checks.groupby("name", sort=False):
        disp.append({"Check (per run)": name, "Expected": g.expected.iloc[0],
                     "Observed (runs)": " / ".join(str(v) for v in g.observed), "Passed": f"{int(g.passed.astype(str).eq('True').sum())}/{len(g)}"})
    for name, g in stages.groupby("name", sort=False):
        s = summ(g.seconds)
        disp.append({"Check (per run)": f"time: {name}", "Expected": "", "Observed (runs)": f"{pm(s['mean'], s['sd'], 1)} s", "Passed": ""})
    emit("Tab_T6-01_e2e", d, pd.DataFrame(disp), "lrrr")
    VERDICTS["T6"] = dict(passed=int(checks.passed.astype(str).eq("True").sum()), total=len(checks), runs=d.run.nunique())


# ------------------------------------------------------------------ T7 Monte Carlo and gaming


def t7() -> None:
    mc, win, gm = read("T7-01_montecarlo.csv"), read("T7-01_windows.csv"), read("T7-02_gaming.csv")
    disp, num = [], []
    if mc is not None:
        gap = mc[mc.metric == "gap_2050_t"].value.astype(float)
        cross = mc[mc.metric == "gap_2050_t"].crosses.astype(str).eq("True").sum()
        s = summ(gap)
        p = gap.quantile([0.025, 0.5, 0.975]).tolist()
        num.append(dict(item="mc_gap_2050_t", **s, p2_5=p[0], p50=p[1], p97_5=p[2], crossings=int(cross)))
        disp.append({"Experiment": "T7-01 US start, normal (SD 3%)",
                     "Metric": "2050 gap (t)", "Mean ± SD": pm(s["mean"], s["sd"]),
                     "2.5 / 50 / 97.5 pct": f"{p[0]:,.0f} / {p[1]:,.0f} / {p[2]:,.0f}",
                     "Note or 95% CI": f"{int(cross)} of {s['n']:,} cross"})
        VERDICTS["H3b"] = dict(cross=int(cross), n=s["n"])
    if win is not None:
        for cfg, g in win.groupby("config_id", sort=False):
            kv = g.set_index("metric")["value"]
            disp.append({"Experiment": f"T7-01 BAU window {cfg.split('_', 1)[1].replace('_', '–')}",
                         "Metric": "BAU 2050 gap (t)", "Mean ± SD": f"{float(kv['gap_2050_t']):,.0f}",
                         "2.5 / 50 / 97.5 pct": "--", "Note or 95% CI": f"r = {float(kv['rate_raw']):.4f}"})
    if gm is not None:
        for meth, label in [("gamed_entity_all_disclosed", "T7-02 entity discloses 6/6"),
                            ("gamed_certifier_full_verify_max_scores", "T7-02 certifier inflates")]:
            for met, unit in [("ci_gain_bps", "CI gain (bps)"), ("reward_gain_pct", "Reward gain (%)")]:
                v = gm[(gm.method == meth) & (gm.metric == met)].value.astype(float)
                s = summ(v)
                num.append(dict(item=f"{meth}:{met}", **s))
                disp.append({"Experiment": label if met == "ci_gain_bps" else "", "Metric": unit,
                             "Mean ± SD": pm(s["mean"], s["sd"], 1),
                             "2.5 / 50 / 97.5 pct": "{:,.1f} / {:,.1f} / {:,.1f}".format(*v.quantile([0.025, 0.5, 0.975]).tolist()),
                             "Note or 95% CI": f"[{s['ci_low']:.1f}, {s['ci_high']:.1f}]"})
    emit("Tab_T7_robustness", pd.DataFrame(num), pd.DataFrame(disp), "llrrr")


# ------------------------------------------------------------------ hypotheses


def hypotheses() -> None:
    V = VERDICTS
    rows = []

    def add(h, claim, expected, observed, verdict, evidence):
        rows.append({"H": h, "Claim": claim, "Week 4 expectation": expected, "Observed": observed, "Verdict": verdict,
                     "Evidence": evidence})

    if "H1" in V:
        v = V["H1"]
        ok = v["contracts_t4"] >= 9 and len(v["db_missed"]) >= 2 and set(v["contracts_a"]) >= {"A1", "A2"}
        add("H1", "Contracts block misuse the DB misses", "≥ 9/12 blocked, A1/A2 blocked; DB misses ≥ 2",
            f"{v['contracts_t4']}/12 blocked or detected; A1, A2 {'blocked' if set(v['contracts_a']) >= {'A1', 'A2'} else 'not blocked'}; DB misses {', '.join(v['db_missed']) or 'none'}",
            "Supported" if ok else "Rejected", "Tab_T1-02_misuse, Tab_T2-02_ablation")
    if "H2" in V:
        v = V["H2"]
        ok = v["conflicts"] == 0 and v["spread"] <= 2
        src = "contract" if v["onchain"] else "Python model"
        add("H2", "The filter excludes declared affiliations", "0 conflicts / 1,000, spread ≤ 2; random ≈ 50",
            f"{src} filter: {v['conflicts']} declared conflicts by design; max spread {v['spread']}; random mean {v['random_mean']:.1f}",
            "Supported" if ok else "Rejected", "Tab_T1-04_assignment")
    if "H3a" in V:
        v, b = V["H3a"], V.get("H3b", {})
        ok = v["bau_ok"] and v["gap"] > 0 and b.get("cross", 999) <= 0.05 * b.get("n", 1)
        add("H3", "NYC scenario reproduces", "BAU error < 0.5%; US gap > 0 (≈ 290,288 t); ≤ 5% draws cross",
            f"BAU error {v['bau_err']:.1e}; gap {v['gap']:,.0f} t; {b.get('cross', '?')}/{b.get('n', '?')} draws cross",
            "Supported" if ok else "Rejected", "Tab_T1-01_reproduction, Tab_T7_robustness")
    if "H4" in V:
        v = V["H4"]
        ok = v["weight_max"] <= 100
        add("H4", "CI is stable under AHP weight error", "any weight ±20% moves CI ≤ 100 bps",
            f"Max {v['weight_max']:.0f} bps in {v['weight_n']} weight tests; subjective max {v['subjective_max']:.0f} bps (equal scores)"
            + (f"; on-chain = Python {v['onchain_match']}/{v['onchain_n']}" if v["onchain_match"] is not None else ""),
            "Supported" if ok else "Rejected", "Tab_T2-01_sensitivity")
    if "H5" in V:
        v = V["H5"]
        pk = V.get("H5_packing", 0)
        ok = v["within"] == v["total"] and v.get("lifecycle_max", 1e9) <= 900_000 and v["max_n_diff"] < 0.01 and pk >= 20_000
        add("H5", "Gas is bounded and does not grow with N", "±25% of Table B3; lifecycle ≤ 900k; N effect < 1%; packing ≥ 20k",
            f"{v['within']}/{v['total']} within ±25% (max {v['max_ratio']:.2f}× est.); max mean lifecycle {v.get('lifecycle_max', 0):,.0f}; N effect ≤ {v['max_n_diff']:.2%}; packing saves {pk:,.0f}",
            "Supported" if ok else "Rejected", "Tab_T5-01_gas, Tab_T5-03_lifecycle, Tab_T2-03_packing")
    if "H6" in V:
        v = V["H6"]
        add("H6", "Sepolia confirms in ≤ 24 s, DB ≤ 20 ms", "chain median 7–15 s; DB median ≤ 20 ms; ratio ≥ 300×",
            f"DB median {v['db_median_ms']:.2f} ms; Sepolia not run" if not v["chain"] else "see table",
            "Inconclusive" if not v["chain"] else "see table", "Tab_T5-02_latency")
    if "H7" in V:
        v = V["H7"]
        ok = v["max_err"] < 1 and v["violations"] == 0
        add("H7", "Truncation loses less than 1 bp", "Truncation error < 1 bp on 10,000 inputs; 0 violations",
            f"Sample ({v['n']:,}): {pm(v['mean_err'], v['sd_err'], 3)} bps, max {v['max_err']:.4f} bps; {v['violations']} violations",
            "Supported" if ok else "Rejected", "Tab_T1-03_ci_error")
    df = pd.DataFrame(rows)
    emit("Tab_hypotheses", df, df[["H", "Week 4 expectation", "Observed", "Verdict"]], "@{}lp{4.1cm}p{5.4cm}l@{}")
    (PROC / "verdicts.json").write_text(json.dumps(VERDICTS, indent=2, default=str), encoding="utf-8")


def main() -> None:
    for fn in (t1_01, t1_02, t1_03, t1_04, t2_01, t2_02_03, t5_01, t5_02, t6_01, t7, hypotheses):
        fn()


if __name__ == "__main__":
    main()
