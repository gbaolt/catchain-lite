"""Build every results figure from results/raw/ (PDF for the paper, PNG at 300 dpi).

Run: uv run python scripts/results/figures.py
Colours follow the Okabe-Ito order in paper_style.py; the baseline is always COLORS[0]
and CATchain-Lite is always COLORS[1].
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from paper_style import COLORS, GREY, LINES, MARKERS, save, setup  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "results" / "raw"


def read(name: str) -> pd.DataFrame | None:
    p = RAW / name
    return pd.read_csv(p) if p.is_file() else None


def fig_t1_01() -> None:
    d = read("T1-01_runs.csv")
    if d is None:
        return
    fig, ax = setup("single", 0.72)
    series = [("bau_emissions", "BAU emissions", 0), ("bau_goal", "BAU-derived goal", 1),
              ("us_emissions", "US-aligned emissions", 2), ("us_goal", "US-derived goal", 3)]
    for cfg, label, k in series:
        g = d[(d.config_id == cfg)]
        ours = g[g.metric == "ours_t"].sort_values("year")
        sheet = g[g.metric == "sheet_t"].sort_values("year")
        ax.plot(ours.year, ours.value / 1e6, color=COLORS[k], linestyle=LINES[k], label=f"{label} (ours)")
        ax.plot(sheet.year[::5], sheet.value[::5] / 1e6, color=COLORS[k], marker=MARKERS[k], linestyle="none",
                markerfacecolor="none", markersize=3.5)
    ax.set_xlabel("Year")
    ax.set_ylabel("Mt CO$_2$e")
    ax.legend(ncol=1, loc="lower left")
    ax.text(0.99, 0.98, "markers: original spreadsheet (every 5 years)", transform=ax.transAxes, ha="right", va="top",
            fontsize=6.5, color=GREY)
    save(fig, "Fig_T1-01_trajectories")


def fig_t1_04() -> None:
    r = read("T1-04_random_baseline.csv")
    oc = read("T1-04_onchain.csv")
    if r is None:
        return
    fig, ax = setup("single", 0.62)
    x = np.arange(4)
    width = 0.38
    rnd = r[(r.method == "random") & (r.metric == "assigned_count")]
    rnd_m = rnd.assign(v=rnd.value.astype(float)).groupby("certifier").v
    if oc is not None:
        rr = oc[oc.metric.str.startswith("count_c")].assign(c=lambda t: t.metric.str[-1].astype(int), v=lambda t: t.value.astype(float))
        rr_g = rr.groupby("c").v
        rr_label = "Round-robin contract"
    else:
        rr = r[(r.method == "round_robin_python") & (r.metric == "assigned_count")]
        rr_g = rr.assign(v=rr.value.astype(float), c=rr.certifier.astype(int)).groupby("c").v
        rr_label = "Round-robin model"
    conf_r = r[(r.method == "random") & (r.metric == "conflicts")].value.astype(float).mean()
    conf_o = 0.0 if oc is None else oc[oc.metric == "conflicts"].value.astype(float).mean()
    ax.bar(x - width / 2, rnd_m.mean().values, width, yerr=rnd_m.std().values, color=COLORS[0], hatch="//",
           edgecolor="white", label=f"Random (baseline), {conf_r:.1f} conflicts")
    ax.bar(x + width / 2, rr_g.mean().values, width, yerr=rr_g.std().values, color=COLORS[1],
           edgecolor="white", label=f"{rr_label}, {conf_o:.0f} conflicts")
    ax.set_xticks(x, ["C1", "C2", "C3", "C4 (affiliated\nwith entity 1)"])
    ax.set_ylabel("Assignments per 1,000 (mean ± SD, 3 seeds)")
    ax.set_ylim(0, 330)
    ax.legend(loc="upper center", ncol=1)
    save(fig, "Fig_T1-04_assignment")


def fig_t2_01() -> None:
    d = read("T2-01_sensitivity.csv")
    if d is None:
        return
    delta = d[d.metric == "delta_bps"].assign(a=lambda t: t.value.astype(float).abs())
    groups = [("subjective_score", "Subjective score ±20%"), ("objective_criterion", "Objective criterion ±20%"),
              ("weight_subjective", "Subjective AHP weight ±20%"), ("weight_objective", "Objective AHP weight ±20%"),
              ("alpha", r"$\alpha \in [0.3, 0.7]$")]
    fig, ax = setup("single", 0.62)
    y = np.arange(len(groups))
    h = 0.26
    for k, prof in enumerate(("low", "reference", "high")):
        vals = [delta[(delta.factor_group == fg) & (delta.profile == prof)].a.max() for fg, _ in groups]
        ax.barh(y + (k - 1) * h, vals, h, color=COLORS[k + 2], label=f"{prof} profile", hatch=["", "//", ".."][k],
                edgecolor="white")
    ax.axvline(100, color=GREY, linestyle="--", linewidth=0.8)
    ax.text(104, len(groups) - 0.75, "H4 bound (100 bps)", fontsize=6.5, color=GREY)
    ax.set_yticks(y, [g[1] for g in groups])
    ax.set_xlabel("max |ΔCI| (bps)")
    ax.legend(loc="lower center", bbox_to_anchor=(0.45, 1.0), ncol=3, columnspacing=1.0)
    save(fig, "Fig_T2-01_sensitivity")


FN = ["setWeights", "addCertifier", "setAffiliation", "publishGoal", "registerProject", "assignCertifier",
      "validate", "submitMonitoringReport", "verifyProject", "approveIssuance", "safeTransferFrom", "retire",
      "certify", "revoke"]


def fig_t5_01() -> None:
    g = read("T5-01_gas.csv")
    if g is None:
        return
    g = g[g.gas_used.notna()]
    rows = []
    for fn in FN:
        for est, h in g[g.function == fn].groupby("estimated_gas"):
            warm = fn in ("safeTransferFrom", "retire") and est < 50_000
            rows.append((fn + (" (warm)" if warm else ""), est, h.gas_used.astype(float).mean(), h.gas_used.astype(float).std()))
    fig, ax = setup("lncs", 0.34)
    x = np.arange(len(rows))
    w = 0.4
    est = np.array([r[1] for r in rows]) / 1000
    meas = np.array([r[2] for r in rows]) / 1000
    sd = np.array([r[3] for r in rows]) / 1000
    ax.bar(x - w / 2, est, w, color=COLORS[0], hatch="//", edgecolor="white", label="Week 4 estimate (Table B3)")
    ax.bar(x + w / 2, meas, w, yerr=sd, color=COLORS[1], edgecolor="white", label="Measured on Anvil (mean ± SD)")
    ax.errorbar(x - w / 2, est, yerr=[est * 0, est * 0.25], fmt="none", ecolor=GREY, elinewidth=0.6, capsize=1.5)
    ax.set_xticks(x, [r[0] for r in rows], rotation=35, ha="right")
    ax.set_ylabel("Gas (thousands)")
    ax.legend(loc="upper left")
    save(fig, "Fig_T5-01_gas")


def fig_t5_02() -> None:
    db = read("T5-02_db_latency.csv")
    if db is None:
        return
    fig, ax = setup("single", 0.62)
    for k, (fn, g) in enumerate(db.groupby("function", sort=False)):
        v = np.sort(g.latency_s.astype(float).values * 1000)
        ax.step(v, np.arange(1, len(v) + 1) / len(v), where="post", color=COLORS[k], linestyle=LINES[k],
                label=fn.replace("_", " "))
    ax.axvline(20, color=GREY, linestyle="--", linewidth=0.8)
    ax.text(19, 0.05, "H6 DB bound 20 ms", ha="right", fontsize=6.5, color=GREY)
    ax.set_xscale("log")
    ax.set_xlabel("PostgreSQL commit latency (ms, log scale)")
    ax.set_ylabel("ECDF")
    ax.legend(loc="center right")
    save(fig, "Fig_T5-02_db_latency_ecdf")


def fig_t7_01() -> None:
    mc = read("T7-01_montecarlo.csv")
    if mc is None:
        return
    gap = mc[mc.metric == "gap_2050_t"].value.astype(float) / 1000
    fig, ax = setup("single", 0.58)
    ax.hist(gap, bins=40, color=COLORS[1], edgecolor="white", linewidth=0.3)
    ax.axvline(0, color=COLORS[0], linestyle="--", linewidth=1)
    ax.axvline(290.288, color=GREY, linestyle=":", linewidth=1)
    ax.text(0, ax.get_ylim()[1] * 0.92, " gap = 0", color=COLORS[0], fontsize=6.5)
    ax.text(292, ax.get_ylim()[1] * 0.80, " point estimate", color=GREY, fontsize=6.5)
    ax.set_xlabel("US-aligned 2050 gap $E_{2050} - G_{2050}$ (kt)")
    ax.set_ylabel("Draws (of 1,000)")
    save(fig, "Fig_T7-01_montecarlo")


def main() -> None:
    for fn in (fig_t1_01, fig_t1_04, fig_t2_01, fig_t5_01, fig_t5_02, fig_t7_01):
        fn()


if __name__ == "__main__":
    main()
