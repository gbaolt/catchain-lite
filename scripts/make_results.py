"""One command for the whole results package (the Makefile's `make results` calls this).

  uv run --all-packages python scripts/make_results.py            # tables + figures + manifest from results/raw
  uv run --all-packages python scripts/make_results.py --run      # rerun every experiment first (about 30 min)

--run needs anvil on PATH and PostgreSQL 16 on localhost:5432 (docker compose up -d).
Raw files are written only by the experiment runners and are never edited by hand.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = [sys.executable]
EXPERIMENTS = [
    ("analysis", PY + ["scripts/experiments/analysis_experiments.py", "all"]),
    ("baseline", PY + ["scripts/experiments/baseline_experiments.py", "all"]),
    ("chain", PY + ["scripts/experiments/chain_experiments.py", "all"]),
]

# result_id, type, file, scenario, hypothesis, source, command, paper_use
MANIFEST = [
    ("table", "Tab_hypotheses", "all", "H1-H7", "results/processed/verdicts.json", "Table 11"),
    ("table", "Tab_T1-01_reproduction", "T1-01", "H3", "results/raw/T1-01_summary.csv", "Table 4"),
    ("table", "Tab_T1-02_misuse", "T1-02", "H1", "results/raw/T1-02_chain.csv;results/raw/T1-02_db.csv", "Table 5"),
    ("table", "Tab_T2-02_ablation", "T2-02", "H1", "results/raw/T2-02_ablation.csv;results/raw/T2-03_gas.csv", "Table 6"),
    ("table", "Tab_T1-04_assignment", "T1-04", "H2", "results/raw/T1-04_random_baseline.csv;results/raw/T1-04_onchain.csv", "Table 7"),
    ("table", "Tab_T2-01_sensitivity", "T2-01", "H4", "results/raw/T2-01_sensitivity.csv;results/raw/T2-01_onchain_check.csv", "text, Sect. 5.4"),
    ("table", "Tab_T5-01_gas", "T5-01", "H5", "results/raw/T5-01_gas.csv", "Table 8"),
    ("table", "Tab_T5-03_lifecycle", "T5-03", "H5",
     "results/raw/T5-03_lifecycle.csv;results/raw/T5-01_gas.csv;packages/params/scenarios/workload_N10.json",
     "Table 9"),
    ("table", "Tab_T2-03_packing", "T2-03", "H5", "results/raw/T2-03_gas.csv", "text, Sect. 5.5"),
    ("table", "Tab_T5-02_latency", "T5-02", "H6", "results/raw/T5-02_db_latency.csv", "text, Sect. 5.6"),
    ("table", "Tab_T1-03_ci_error", "T1-03", "H7", "results/raw/T1-03_ci_error.csv", "text, Sect. 5.4"),
    ("table", "Tab_T6-01_e2e", "T6-01", "all", "results/raw/T6-01_e2e.csv", "text, Sect. 5.7"),
    ("table", "Tab_T7_robustness", "T7-01;T7-02", "H3;exploratory", "results/raw/T7-01_montecarlo.csv;results/raw/T7-01_windows.csv;results/raw/T7-02_gaming.csv", "Table 10"),
    ("figure", "Fig_T1-01_trajectories", "T1-01", "H3", "results/raw/T1-01_runs.csv", "Fig. 2"),
    ("figure", "Fig_T1-04_assignment", "T1-04", "H2", "results/raw/T1-04_random_baseline.csv;results/raw/T1-04_onchain.csv", "Fig. 3"),
    ("figure", "Fig_T2-01_sensitivity", "T2-01", "H4", "results/raw/T2-01_sensitivity.csv", "Fig. 4"),
    ("figure", "Fig_T5-01_gas", "T5-01", "H5", "results/raw/T5-01_gas.csv", "Fig. 5"),
    ("figure", "Fig_T5-02_db_latency_ecdf", "T5-02", "H6", "results/raw/T5-02_db_latency.csv", "repository only"),
    ("figure", "Fig_T7-01_montecarlo", "T7-01", "H3", "results/raw/T7-01_montecarlo.csv", "repository only"),
]


def run(cmd: list[str], log: Path | None = None, env: dict | None = None) -> None:
    print("$", " ".join(cmd), flush=True)
    if log:
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("w", encoding="utf-8") as f:
            subprocess.run(cmd, cwd=ROOT, check=True, stdout=f, stderr=subprocess.STDOUT, env=env)
    else:
        subprocess.run(cmd, cwd=ROOT, check=True, env=env)


def run_tests() -> None:
    """T3 functional and T4 security suites as JUnit XML (200 Hypothesis examples per property)."""
    env = dict(os.environ, CATCHAIN_FUZZ_EXAMPLES="200")
    xml = ROOT / "results" / "raw" / "T3_T4_tests.xml"
    ape = Path(sys.executable).with_name("ape.exe" if os.name == "nt" else "ape")
    cmd = [str(ape), "test", "tests", "-q", f"--junitxml={xml}"]
    print("$", " ".join(cmd), flush=True)
    log = ROOT / "results" / "logs" / "T3_T4_tests.log"
    with log.open("w", encoding="utf-8") as f:
        subprocess.run(cmd, cwd=ROOT / "apps" / "chain", check=True, stdout=f, stderr=subprocess.STDOUT, env=env)


def commit_of(source: str) -> str:
    first = ROOT / source.split(";")[0]
    if first.suffix == ".csv" and first.is_file():
        with first.open(encoding="utf-8") as f:
            row = next(csv.DictReader(f), {})
            return row.get("git_commit", "")
    return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()


def write_manifest() -> None:
    out = ROOT / "results" / "RESULTS_MANIFEST.csv"
    today = dt.date.today().isoformat()
    cmd = {"table": "python scripts/results/tables.py", "figure": "python scripts/results/figures.py"}
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["result_id", "type", "file", "scenario_id", "hypothesis", "source_data", "script_command",
                    "git_commit", "run_date", "slide_no", "paper_use", "note"])
        for i, (kind, stem, sid, hyp, src, use) in enumerate(MANIFEST, 1):
            path = f"results/tables/{stem}.csv" if kind == "table" else f"results/figures/{stem}.pdf"
            exists = (ROOT / path).is_file()
            note = "" if exists else "missing: source data not produced"
            if exists and stem == "Tab_T5-03_lifecycle":
                with (ROOT / src.split(";")[0]).open(encoding="utf-8") as raw:
                    source_date = next(csv.DictReader(raw))["run_date"]
                note = f"Source run {source_date}. Table regenerated {today}."
            w.writerow([f"R{i}", kind, path, sid, hyp, src, cmd[kind], commit_of(src), today, "", use,
                        note])
    print(f"wrote {out.relative_to(ROOT)}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", action="store_true", help="rerun every experiment before aggregating")
    ap.add_argument("--only", choices=[name for name, _ in EXPERIMENTS] + ["tests"], action="append")
    args = ap.parse_args()
    if args.run or args.only:
        # Ape can keep stale bytecode after a source edit; rebuild before measuring.
        ape = Path(sys.executable).with_name("ape.exe" if os.name == "nt" else "ape")
        subprocess.run([str(ape), "compile", "--force"], cwd=ROOT / "apps" / "chain", check=True)
        for name, cmd in EXPERIMENTS:
            if args.only and name not in args.only:
                continue
            run(cmd, ROOT / "results" / "logs" / f"run_{name}.log")
        if not args.only or "tests" in args.only:
            run_tests()
    run(PY + ["scripts/results/tables.py"])
    run(PY + ["scripts/results/figures.py"])
    write_manifest()


if __name__ == "__main__":
    main()
