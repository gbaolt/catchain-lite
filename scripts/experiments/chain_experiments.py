"""On-chain experiments on a local Anvil node through Ape.

Usage:
  uv run --all-packages python scripts/experiments/chain_experiments.py \
      {t1-02,t1-03,t1-04,t2-01,t2-02,t2-03,t5-01,t6-01,all}

Every run writes long-format CSVs into results/raw/ (never edited by hand) and keeps
every observation, including failed ones. Gas is measured on Anvil (chain id 31337);
Anvil timings are never reported as blockchain latency.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import os
import platform
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CHAIN_DIR = ROOT / "apps" / "chain"
RAW = ROOT / "results" / "raw"
LOGS = ROOT / "results" / "logs"
PARAMS = ROOT / "packages" / "params"

os.chdir(CHAIN_DIR)  # Ape reads ape-config.yaml from the working directory

from ape import Project, accounts, chain, networks  # noqa: E402

from catchain_chain import misuse  # noqa: E402
from catchain_chain.system import (  # noqa: E402
    BUFFER,
    CERT4,
    ENT1,
    ProjectSpec,
    Weights,
    account_of,
    ci_real,
    ci_reference,
    deploy_system,
    h,
    lifecycle,
    load_weights,
    unpack,
)

ESTIMATED_GAS = {  # Week 4 Table B3
    "setWeights": 55_000,
    "addCertifier": 52_000,
    "setAffiliation": 47_000,
    "publishGoal": 94_000,
    "registerProject": 166_000,
    "assignCertifier": 72_000,
    "validate": 54_000,
    "submitMonitoringReport": 133_000,
    "verifyProject": 176_000,
    "approveIssuance": 150_000,
    "safeTransferFrom": 54_000,
    "safeTransferFrom_overwrite": 37_000,
    "retire": 60_000,
    "retire_overwrite": 43_000,
    "certify": 60_000,
    "revoke": 70_000,
}


# Paths whose uncommitted changes mark a run "-dirty"; results/ and docs do not.
CODE_PATHS = ["apps", "packages", "scripts/experiments", "scripts/run_analysis.py", "uv.lock"]

def git_commit() -> str:
    try:
        sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "--", *CODE_PATHS], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"
    return sha + ("-dirty" if dirty else "")


META = {"git_commit": git_commit(), "run_date": dt.date.today().isoformat(), "machine": platform.platform()}


def write_csv(name: str, rows: list[dict[str, Any]]) -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / name
    cols: list[str] = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {path.relative_to(ROOT)} ({len(rows)} rows)")
    return path


def accts() -> list[Any]:
    return list(accounts.test_accounts)


def proj() -> Any:
    return Project(CHAIN_DIR)


def run_row(scenario: str, hyp: str, method: str, config: str, seed: Any, metric: str, value: Any, **extra: Any) -> dict:
    return {
        "scenario_id": scenario, "hypothesis": hyp, "method": method, "config_id": config, "seed": seed,
        "fold": "", "metric": metric, "value": value, "dataset": "workload@seed355", "split": "n/a",
        **META, **extra,
    }


# ------------------------------------------------------------------ T1-02 / T2-02


def t1_02() -> None:
    p, a = proj(), accts()
    rows = []
    for case in misuse.CASES:
        obs = case(misuse.Ctx(p, a, chain))
        rows.append({"scenario_id": "T1-02", "system": "contracts", **obs.row(), **META})
    write_csv("T1-02_chain.csv", rows)


def t2_02() -> None:
    p, a = proj(), accts()
    rows = []
    for build in ("Registry", "RegistryB1", "RegistryB2"):
        for case in misuse.T4_CASES:
            try:
                obs = case(misuse.Ctx(p, a, chain, registry_name=build)).row()
            except Exception as err:  # the B2 report signature breaks the T4-11 attacker contract
                obs = {"test_id": case.__name__.upper().replace("_", "-"), "outcome": "not_applicable",
                       "observed": f"harness error on {build}: {type(err).__name__}", "passed": ""}
            rows.append({"scenario_id": "T2-02", "hypothesis": "H1", "build": build, **obs, **META})
    # B1 targeted check: a non-assigned certifier verifies (this is what B1 opens up).
    # B2 targeted check: late report with no disclosures, entity self-reports on time and 6/6.
    for build in ("Registry", "RegistryB2"):
        sysm = deploy_system(p, a, registry_name=build)
        spec = misuse._spec(label=f"late-{build}")
        spec.on_time, spec.mask = False, 0
        if build == "RegistryB2":
            spec.claimed = (True, 6)
        pid, _ = lifecycle(sysm, spec, chain, goal_target=misuse.GOAL)
        prj = sysm.registry.projects(pid)
        rows.append({
            "scenario_id": "T2-02", "hypothesis": "H1", "build": build, "test_id": "B2-gaming",
            "case": "late report, 0 of 6 disclosures; B2 entity claims on time and 6/6",
            "metric": "ci_bps", "metric_value": prj.ci_bps,
            "observed": f"criteria={unpack(prj.criteria_packed, 5)} reward={prj.reward}", **META,
        })
    write_csv("T2-02_ablation.csv", rows)


# ------------------------------------------------------------------ T1-03


def t1_03(n: int = 10_000) -> None:
    p, a = proj(), accts()
    sysm = deploy_system(p, a)
    w = sysm.weights
    rng = np.random.default_rng(355)
    inputs = [([0] * 10, 1), ([10_000] * 10, 10**7), ([10_000] * 10, 1), ([0] * 10, 10**7)]
    for _ in range(n):
        inputs.append(([int(x) for x in rng.integers(0, 10_001, size=10)], int(rng.integers(1, 10**7 + 1))))
    rows = []
    t0 = time.perf_counter()
    for i, (crit, base) in enumerate(inputs):
        ci_int, reward, buffer = sysm.ci.previewIssuance(crit, base)
        real = ci_real(w, crit)
        rows.append({
            "scenario_id": "T1-03", "hypothesis": "H7", "input_id": i, "kind": "edge" if i < 4 else "random",
            "seed": 355, "base": base, "ci_int": ci_int, "ci_python_int": ci_reference(w, crit),
            "ci_real": f"{real:.6f}", "abs_error_bps": f"{abs(ci_int - real):.6f}",
            "reward": reward, "buffer": buffer,
            "in_range": 0 <= ci_int <= 10_000, "conserved": reward + buffer == base,
            "matches_python": ci_int == ci_reference(w, crit), **META,
        })
    LOGS.mkdir(parents=True, exist_ok=True)
    (LOGS / "T1-03_timing.txt").write_text(f"{len(inputs)} eth_call in {time.perf_counter() - t0:.1f} s\n")
    write_csv("T1-03_ci_error.csv", rows)


# ------------------------------------------------------------------ T1-04


def t1_04(n: int = 1000) -> None:
    p, a = proj(), accts()
    rows, per_assign = [], []
    goal_years = (2027, 2028, 2029, 2030)
    for seed in (355, 356, 357):
        rng = np.random.default_rng(seed)
        entities = [5 + int(i) for i in rng.integers(0, 5, size=n)]  # same first draw as the workload generator
        sysm = deploy_system(p, a)
        for e in range(5, 10):
            sysm.registry.publishGoal(goal_years[0], 10_000, h(f"g{e}"), sender=a[e])
        due = chain.pending_timestamp + 10**7
        counts = {c: 0 for c in range(1, 5)}
        conflicts = 0
        for k, e in enumerate(entities):
            rx = sysm.registry.registerProject(goal_years[0], 1000, due, h(f"t104-{seed}-{k}"), sender=a[e])
            pid = int(rx.return_value)
            ax = sysm.registry.assignCertifier(pid, sender=sysm.manager)
            cert = sysm.registry.projects(pid).certifier
            ci = next(i for i in range(1, 5) if a[i].address == cert)
            counts[ci] += 1
            conflict = ci == CERT4 and e == ENT1
            conflicts += conflict
            per_assign.append({"scenario_id": "T1-04", "seed": seed, "k": k, "entity": e, "certifier": ci,
                               "conflict": conflict, "gas_used": ax.gas_used, **META})
        non_aff = [counts[1], counts[2], counts[3]]
        for metric, value in [("conflicts", conflicts), ("spread_non_affiliated", max(non_aff) - min(non_aff)),
                              *[(f"count_c{c}", counts[c]) for c in range(1, 5)]]:
            rows.append(run_row("T1-04", "H2", "round_robin_onchain", "n1000", seed, metric, value))
    write_csv("T1-04_onchain.csv", rows)
    write_csv("T1-04_assignments.csv", per_assign)


# ------------------------------------------------------------------ T2-01 on-chain check


def t2_01() -> None:
    src = ROOT / "results" / "raw" / "T2-01_sensitivity.csv"
    settings = [r for r in csv.DictReader(src.open()) if r["metric"] == "ci_setting_bps"]
    p, a = proj(), accts()
    cache: dict[tuple, Any] = {}
    rows = []
    for r in settings:
        obj = [int(x) for x in r["w_obj"].split()]
        subj = [int(x) for x in r["w_subj"].split()]
        alpha, beta = int(r["alpha"]), int(r["beta"])
        key = (*obj, *subj, alpha, beta)
        if key not in cache:
            ci = p.CredibilityIndex.deploy(a[0], sender=a[0])
            ok, why = misuse.attempt(lambda: ci.setWeights(obj, subj, alpha, beta, sender=a[0]))
            cache[key] = ci if ok else why
        crit = [int(x) for x in r["criteria"].split()] + [int(x) for x in r["scores"].split()]
        onchain = cache[key] if isinstance(cache[key], str) else cache[key].previewIssuance(crit, 10_000)[0]
        rows.append({"scenario_id": "T2-01", "hypothesis": "H4", "profile": r["profile"], "config_id": r["config_id"],
                     "factor_group": r["factor_group"], "ci_python_bps": int(r["value"]), "ci_onchain_bps": onchain,
                     "match": int(r["value"]) == onchain, **META})
    write_csv("T2-01_onchain_check.csv", rows)


# ------------------------------------------------------------------ T2-03


def t2_03() -> None:
    p, a = proj(), accts()
    rows = []
    for build in ("CredibilityIndex", "CredibilityIndexUnpacked"):
        sysm = deploy_system(p, a, ci_name=build)
        for seed in range(10):
            rng = np.random.default_rng(seed)
            spec = misuse._spec(entity=5 + seed % 5, label=f"t203-{build}-{seed}")
            spec.baseline_t = int(rng.integers(600, 6500))
            spec.verified_t = int(spec.baseline_t * rng.uniform(0.75, 0.95))
            spec.scores = [int(x) for x in rng.integers(5000, 10_001, size=5)]
            pid, rx = lifecycle(sysm, spec, chain, goal_target=misuse.GOAL)
            rows.append({"scenario_id": "T2-03", "contract": "Registry", "function": "approveIssuance",
                         "input_size": 1, "state": "new" if seed == 0 else "overwrite", "build": build,
                         "seed": seed, "gas_used": rx["approveIssuance"].gas_used, "estimated_gas": 150_000,
                         "network": "anvil-31337", **META})
    write_csv("T2-03_gas.csv", rows)


# ------------------------------------------------------------------ T5-01 / T5-03


def _preload(sysm, a, n: int) -> None:
    due = chain.pending_timestamp + 10**8
    for e in range(5, 10):
        if sysm.registry.goals(a[e], 2027).published_at == 0:
            sysm.registry.publishGoal(2027, 10_000, h(f"pre{e}"), sender=a[e])
    for k in range(n):
        sysm.registry.registerProject(2027, 1000, due, h(f"pre-{k}"), sender=a[5 + k % 5])


def t5_01(sizes=(1, 10, 100, 1000), calls: int = 10) -> None:
    p, a = proj(), accts()
    gas_rows, life_rows = [], []

    def rec(fn: str, contract: str, rx: Any, n: int, i: int, state: str, **extra: Any) -> None:
        gas_rows.append({"scenario_id": "T5-01", "contract": contract, "function": fn.replace("_overwrite", ""),
                         "input_size": n, "state": state, "gas_used": rx.gas_used,
                         "estimated_gas": ESTIMATED_GAS[fn], "network": "anvil-31337", "call": i, **META, **extra})

    for n in sizes:
        sysm = deploy_system(p, a)
        reg, credit = sysm.registry, sysm.credit
        _preload(sysm, a, n)
        work = json.loads((PARAMS / "scenarios" / "workload_N10.json").read_text())["projects"]
        life: dict[int, int] = {}
        pids = []
        # setWeights on a fresh CredibilityIndex (first write of the packed slot), as in Table B3
        for i in range(calls):
            fresh = p.CredibilityIndex.deploy(sysm.manager, sender=sysm.manager)
            w = sysm.weights
            rec("setWeights", "CredibilityIndex", fresh.setWeights(w.obj, w.subj, w.alpha, w.beta, sender=sysm.manager), n, i, "new")
        # admin functions: 10 new certifiers (accounts 11..20)
        for i in range(calls):
            c = a[11 + i]
            reg.grantRole(reg.CERTIFIER_ROLE(), c, sender=sysm.manager)
            rec("addCertifier", "Registry", reg.addCertifier(c, sender=sysm.manager), n, i, "new")
            rec("setAffiliation", "Registry", reg.setAffiliation(c, a[ENT1], True, sender=sysm.manager), n, i, "new")
        # goals: 10 new (entity, year) pairs
        for i in range(calls):
            rec("publishGoal", "Registry",
                reg.publishGoal(2031 + i, 9000 + i, h(f"goal-{n}-{i}"), sender=a[6 + i % 4]), n, i, "new")
        # 10 lifecycles with workload data (entities 6..9; entity 1 excluded so 4 certifier rotation is unaffected)
        due = chain.pending_timestamp + 10**8
        for i in range(calls):
            wp = work[i]
            ent = a[6 + i % 4]
            year = 2031 + i
            rx = reg.registerProject(year, wp["expected_t"], due, bytes.fromhex(wp["pdd_hash"][2:]), sender=ent)
            pid = int(rx.return_value)
            pids.append((pid, ent, year, wp))
            rec("registerProject", "Registry", rx, n, i, "new")
            life[pid] = rx.gas_used
        for i, (pid, ent, year, wp) in enumerate(pids):
            rx = reg.assignCertifier(pid, sender=sysm.manager)
            rec("assignCertifier", "Registry", rx, n, i, "new")
            life[pid] += rx.gas_used
        for i, (pid, ent, year, wp) in enumerate(pids):
            cert = account_of(sysm, reg.projects(pid).certifier)
            rx = reg.validate(pid, True, bytes.fromhex(wp["v_hash"][2:]), sender=cert)
            rec("validate", "Registry", rx, n, i, "new")
            life[pid] += rx.gas_used
        for i, (pid, ent, year, wp) in enumerate(pids):
            rx = reg.submitMonitoringReport(pid, bytes.fromhex(wp["r_hash"][2:]), wp["mask"], sender=ent)
            rec("submitMonitoringReport", "Registry", rx, n, i, "new" if i < 4 else "overwrite",
                note="first report of entity" if i < 4 else "entity stats slots already written")
            life[pid] += rx.gas_used
        for i, (pid, ent, year, wp) in enumerate(pids):
            cert = account_of(sysm, reg.projects(pid).certifier)
            rx = reg.verifyProject(pid, wp["baseline_t"], wp["verified_t"], 9000 + i + 100,
                                   bytes.fromhex(wp["v_hash"][2:]), wp["scores"], sender=cert)
            rec("verifyProject", "Registry", rx, n, i, "new" if i < 4 else "overwrite")
            life[pid] += rx.gas_used
        for i, (pid, ent, year, wp) in enumerate(pids):
            rx = reg.approveIssuance(pid, sender=sysm.manager)
            # Only the first issuance flips CredibilityIndex.locked (same labels as T2-03).
            rec("approveIssuance", "Registry", rx, n, i, "new" if i == 0 else "overwrite",
                note="first issuance locks the weights" if i == 0 else "weights already locked")
            life[pid] += rx.gas_used
        buyer = a[21]
        for i, (pid, ent, year, wp) in enumerate(pids):
            rec("safeTransferFrom", "CarbonCredit", credit.safeTransferFrom(ent, buyer, pid, 2, b"", sender=ent), n, i, "new")
            rec("safeTransferFrom_overwrite", "CarbonCredit", credit.safeTransferFrom(ent, buyer, pid, 2, b"", sender=ent), n, i, "overwrite")
        for i, (pid, ent, year, wp) in enumerate(pids):
            bal = credit.balanceOf(ent, pid)
            amt = min(bal // 2, 50)  # goal gap is 100 t
            rx = credit.retire(pid, amt, year, h(f"claim-{i}"), sender=ent)
            rec("retire", "CarbonCredit", rx, n, i, "new")
            life[pid] += rx.gas_used
            rec("retire_overwrite", "CarbonCredit", credit.retire(pid, 1, year, h(f"claim2-{i}"), sender=ent), n, i, "overwrite")
        for i, (pid, ent, year, wp) in enumerate(pids):
            bal = credit.balanceOf(ent, pid)
            need = 100 - credit.retired_for(ent, year)
            if need > 0:
                credit.retire(pid, need, year, h(f"claim3-{i}"), sender=ent)
            rec("certify", "Registry", reg.certify(year, sender=ent), n, i, "new")
        for i, (pid, ent, year, wp) in enumerate(pids):
            rec("revoke", "Registry", reg.revoke(pid, h(f"r{i}"), sender=sysm.manager), n, i, "new")
        for pid, ent, year, wp in pids:
            life_rows.append({"scenario_id": "T5-03", "hypothesis": "H5", "input_size": n, "project_id": pid,
                              "functions": "register+assign+validate+report+verify+approve+retire",
                              "lifecycle_gas": life[pid], "estimated_gas": 811_000, "network": "anvil-31337", **META})
    write_csv("T5-01_gas.csv", gas_rows)
    write_csv("T5-03_lifecycle.csv", life_rows)


# ------------------------------------------------------------------ T6-01


def _sha_files(paths: list[Path]) -> str:
    d = hashlib.sha256()
    for p in sorted(paths):
        d.update(p.read_bytes())
    return d.hexdigest()


def t6_01(runs: int = 3) -> None:
    rows = []
    p = proj()
    a = accts()
    for run in range(1, runs + 1):
        stages: dict[str, float] = {}
        t = time.perf_counter()
        out = subprocess.run(["uv", "run", "python", "scripts/run_analysis.py"], cwd=ROOT, capture_output=True, text=True)
        stages["analysis (Steps 1-3)"] = time.perf_counter() - t
        params_hash = _sha_files(list(PARAMS.rglob("*.json")))
        work = json.loads((PARAMS / "scenarios" / "workload_N10.json").read_text())
        goals = {(g["entity"], g["year"]): g["target_t"] for g in work["goals"]}

        t = time.perf_counter()
        start_block = chain.blocks.head.number
        sysm = deploy_system(p, a)
        stages["deploy + configure (Step 4)"] = time.perf_counter() - t

        t = time.perf_counter()
        reg, credit = sysm.registry, sysm.credit
        for (e, y), target in sorted(goals.items()):
            reg.publishGoal(y, target, h(f"goal-{e}-{y}"), sender=a[e])
        issued, rejected, verified_sum = [], [], 0
        for k, wp in enumerate(work["projects"]):
            spec = ProjectSpec(entity=wp["entity"], year=wp["year"], expected_t=wp["expected_t"], baseline_t=wp["baseline_t"],
                               verified_t=wp["verified_t"], annual_t=wp["annual_t"], mask=wp["mask"], scores=wp["scores"],
                               on_time=True, label=f"e2e-{run}-{k}")
            if k == 0:  # one project is rejected at validation
                pid, _ = lifecycle(sysm, spec, chain, stop_after="ASSIGNED")
                cert = account_of(sysm, reg.projects(pid).certifier)
                reg.validate(pid, False, h("reject"), sender=cert)
                rejected.append(pid)
                continue
            pid, _ = lifecycle(sysm, spec, chain)
            issued.append((pid, wp))
            verified_sum += wp["verified_t"]
        stages["workflow (Steps 5-9)"] = time.perf_counter() - t

        t = time.perf_counter()
        retirements = 0
        for pid, wp in issued[:4]:
            ent = a[wp["entity"]]
            credit.retire(pid, max(1, credit.balanceOf(ent, pid) // 2), wp["year"], h(f"claim-{pid}"), sender=ent)
            retirements += 1
        certs = 0
        for pid, wp in issued:
            if certs == 2:
                break
            ent, year = a[wp["entity"]], wp["year"]
            gap = max(0, reg.annual(ent, year) - goals[(wp["entity"], year)])
            have = credit.retired_for(ent, year)
            if have < gap:
                bal = credit.balanceOf(ent, pid)
                if bal < gap - have:
                    continue
                credit.retire(pid, gap - have, year, h(f"cert-{pid}"), sender=ent)
                retirements += 1
            if not reg.certified(ent, year):
                reg.certify(year, sender=ent)
                certs += 1
        revoked_pid = issued[-1][0]
        reg.revoke(revoked_pid, h("audit"), sender=sysm.manager)
        stages["retire / certify / revoke (Step 10)"] = time.perf_counter() - t

        t = time.perf_counter()
        end = chain.blocks.head.number

        def logs(ev):
            return list(ev.range(start_block, end + 1))

        n_reg = len(logs(reg.ProjectRegistered))
        n_iss = len(logs(reg.CreditsIssued))
        n_rev = len(logs(reg.Revoked))
        n_ret = len(logs(credit.Retired))
        n_cert = len(logs(reg.Certified))
        minted = sum(e.reward + e.buffer for e in logs(reg.CreditsIssued))
        pdd_ok = all(
            bytes(reg.projects(e.id).pdd_hash) == h(f"pdd-e2e-{run}-{k}")
            for k, e in enumerate(logs(reg.ProjectRegistered))
        )
        state_minted = sum(credit.minted(pid) for pid, _ in issued)
        stages["reconcile (getLogs)"] = time.perf_counter() - t
        checks = [
            ("ProjectRegistered events", 10, n_reg),
            ("CreditsIssued events", 9, n_iss),
            ("Revoked events", 1, n_rev),
            ("Retired events >= 4", True, n_ret >= 4),
            ("Certified events", 2, n_cert),
            ("sum minted (events) == sum verified_t", verified_sum, minted),
            ("sum minted (events) == sum minted (state)", state_minted, minted),
            ("pdd hashes match documents", True, pdd_ok),
            ("analysis rerun exit code", 0, out.returncode),
        ]
        for name, expected, observed in checks:
            rows.append({"scenario_id": "T6-01", "run": run, "kind": "check", "name": name, "expected": expected,
                         "observed": observed, "passed": expected == observed, "params_sha256": params_hash, **META})
        for name, secs in stages.items():
            rows.append({"scenario_id": "T6-01", "run": run, "kind": "stage", "name": name, "seconds": round(secs, 3),
                         "params_sha256": params_hash, **META})
    write_csv("T6-01_e2e.csv", rows)


# ------------------------------------------------------------------ main


TASKS = {
    "t1-02": t1_02, "t1-03": t1_03, "t1-04": t1_04, "t2-01": t2_01, "t2-02": t2_02,
    "t2-03": t2_03, "t5-01": t5_01, "t6-01": t6_01,
}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("task", choices=[*TASKS, "all"])
    ap.add_argument("--quick", action="store_true", help="smoke run with small sizes; output goes to results/pilot/")
    args = ap.parse_args()
    if args.quick:
        global RAW
        RAW = ROOT / "results" / "pilot"
        TASKS.update({
            "t1-03": lambda: t1_03(n=100), "t1-04": lambda: t1_04(n=30),
            "t5-01": lambda: t5_01(sizes=(1, 10), calls=10), "t6-01": lambda: t6_01(runs=1),
        })
    names = list(TASKS) if args.task == "all" else [args.task]
    with networks.ethereum.local.use_provider("foundry"):
        for name in names:
            t = time.perf_counter()
            print(f"==> {name}", flush=True)
            TASKS[name]()
            print(f"    {name} done in {time.perf_counter() - t:.0f} s", flush=True)


if __name__ == "__main__":
    sys.exit(main())
