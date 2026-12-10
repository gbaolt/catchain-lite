"""PostgreSQL baseline experiments: T1-02 (misuse cases) and T5-02 DB side (commit latency).

Usage:
    uv run python scripts/experiments/baseline_experiments.py t1-02
    uv run python scripts/experiments/baseline_experiments.py t5-02-db
    uv run python scripts/experiments/baseline_experiments.py all

Needs PostgreSQL 16 from docker-compose.yml (override with CATCHAIN_PG_DSN).
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path

import psycopg

from catchain_baseline import db, misuse
from catchain_baseline.misuse import ENTITIES, ISSUED, MANAGER, YEAR, DUE, drive
from catchain_baseline.registry import Registry, h32

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "results" / "raw"
LOGS = ROOT / "results" / "logs"

T1_COLUMNS = ["scenario_id", "test_id", "system", "principal", "case", "expected", "observed", "outcome",
              "revert_reason", "state_unchanged", "passed", "git_commit", "run_date"]
T5_COLUMNS = ["scenario_id", "function", "window", "tx_hash", "latency_s", "network", "rpc",
              "git_commit", "run_date", "seq"]
N_PER_FUNCTION = 250
NETWORK = "postgresql16-docker-wsl2"
RPC = "psycopg3"


# Paths whose uncommitted changes mark a run "-dirty"; results/ and docs do not.
CODE_PATHS = ["apps", "packages", "scripts/experiments", "scripts/run_analysis.py", "uv.lock"]

def git_commit() -> str:
    try:
        head = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True,
                              text=True, check=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "--", *CODE_PATHS], cwd=ROOT, capture_output=True,
                               text=True, check=True).stdout.strip()
        return head + ("-dirty" if dirty else "")
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def run_date() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def write_csv(path: Path, columns: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=columns)
        w.writeheader()
        w.writerows(rows)


def require_db() -> None:
    if not db.is_reachable():
        sys.exit(f"PostgreSQL unreachable at {db.describe_dsn(db.owner_dsn())}. Start it with:\n"
                 "  wsl docker compose -f docker-compose.yml up -d   (see apps/baseline/README.md)")


# -- T1-02 ---------------------------------------------------------------------------------

def t1_02() -> list[dict]:
    require_db()
    commit, date = git_commit(), run_date()
    rows = misuse.run_all()
    out = [{"scenario_id": "T1-02", "system": "postgresql", **r, "git_commit": commit, "run_date": date}
           for r in rows]
    path = RAW / "T1-02_db.csv"
    write_csv(path, T1_COLUMNS, out)

    print(f"T1-02: {len(out)} attempts over {len(misuse.CASES)} cases -> {path.relative_to(ROOT)}")
    for r in out:
        print(f"  {r['test_id']:6} {r['outcome']:11} passed={str(r['passed']):5} "
              f"{r['revert_reason'][:40]:40} {r['case'][:70]}")
    per_case = {tid: misuse.case_outcome(rows, tid) for tid, _ in misuse.CASES}
    counts: dict[str, int] = {}
    for o in per_case.values():
        counts[o] = counts.get(o, 0) + 1
    print("  per-case outcome (weakest attempt):", per_case)
    print("  per-case counts:", counts)
    print(f"  rows passed vs Week 4 expectation: {sum(r['passed'] for r in out)}/{len(out)}")
    return out


# -- T5-02 DB side ---------------------------------------------------------------------------

def _timed(conn: psycopg.Connection, fn) -> int:
    t0 = time.perf_counter_ns()
    fn()
    conn.commit()
    return time.perf_counter_ns() - t0


def t5_02_db() -> list[dict]:
    require_db()
    commit, date = git_commit(), run_date()
    owner = db.connect_owner()
    schema = "t5_02_db"
    ctx = misuse.setup_fixture(owner, schema)
    setup = ctx.reg  # autocommit connection for untimed setup
    tconn = db.connect_app(schema, autocommit=False)
    timed = Registry(tconn, misuse.NOW)
    lat: list[tuple[str, int]] = []

    # 250 x publish_goal: 5 entities x years 2028..2077.
    for i in range(N_PER_FUNCTION):
        e, year = ENTITIES[i % 5], YEAR + 1 + i // 5
        lat.append(("publish_goal", _timed(tconn, lambda: timed.publish_goal(e, year, 10_000, h32(f"g{i}")))))

    # 250 x register_project against the 2027 goals.
    pids: list[int] = []
    for i in range(N_PER_FUNCTION):
        e = ENTITIES[i % 5]
        lat.append(("register_project", _timed(
            tconn, lambda: pids.append(timed.register_project(e, YEAR, 1_000, DUE, h32(f"p{i}"))))))

    # Untimed: assign every project, then 250 x validate by the assigned certifier.
    certs = {pid: setup.assign_certifier(MANAGER, pid) for pid in pids}
    for pid in pids:
        lat.append(("validate", _timed(tconn, lambda: timed.validate(certs[pid], pid, True, h32(f"v{pid}")))))

    # Untimed: issue one large project, then 250 x retire 1 credit.
    e = ENTITIES[1]
    token = drive(setup, e, ISSUED, expected=1_000, baseline=100_000, verified=100_000)
    for i in range(N_PER_FUNCTION):
        lat.append(("retire", _timed(tconn, lambda: timed.retire(e, token, 1, YEAR, h32(f"c{i}")))))

    version = db.server_version(owner)
    settings = {k: owner.execute(f"SHOW {k}").fetchone()[0]
                for k in ("synchronous_commit", "fsync", "wal_sync_method", "shared_buffers")}
    tconn.close()
    ctx.app.close()
    owner.execute("RESET search_path")
    db.drop_schema(owner, schema)
    owner.close()

    rows = [{"scenario_id": "T5-02", "function": fn, "window": "db", "tx_hash": "",
             "latency_s": f"{ns / 1e9:.9f}", "network": NETWORK, "rpc": RPC,
             "git_commit": commit, "run_date": date, "seq": i + 1} for i, (fn, ns) in enumerate(lat)]
    path = RAW / "T5-02_db_latency.csv"
    write_csv(path, T5_COLUMNS, rows)

    summary = summarize(lat)
    env = environment(version, settings, commit, date)
    LOGS.mkdir(parents=True, exist_ok=True)
    (LOGS / "T5-02_db_env.txt").write_text(env + "\n\n" + summary + "\n", encoding="utf-8")
    print(f"T5-02 DB: {len(rows)} commits -> {path.relative_to(ROOT)}")
    print(summary)
    return rows


def _pct(sorted_vals: list[float], q: float) -> float:
    """Nearest-rank percentile."""
    k = max(0, min(len(sorted_vals) - 1, int(-(-q * len(sorted_vals) // 1)) - 1))
    return sorted_vals[k]


def summarize(lat: list[tuple[str, int]]) -> str:
    groups: dict[str, list[float]] = {}
    for fn, ns in lat:
        groups.setdefault(fn, []).append(ns / 1e6)
    groups["overall"] = [ns / 1e6 for _, ns in lat]
    lines = [f"{'function':18} {'n':>5} {'median_ms':>10} {'p95_ms':>9} {'max_ms':>9} {'mean_ms':>9}"]
    for fn, vals in groups.items():
        s = sorted(vals)
        lines.append(f"{fn:18} {len(s):5d} {statistics.median(s):10.3f} {_pct(s, 0.95):9.3f} "
                     f"{s[-1]:9.3f} {statistics.fmean(s):9.3f}")
    med = statistics.median(groups["overall"])
    lines.append(f"H6 DB bar (median <= 20 ms): {'met' if med <= 20 else 'NOT met'} (overall median {med:.3f} ms)")
    return "\n".join(lines)


def environment(version: str, settings: dict, commit: str, date: str) -> str:
    def cmd(args: list[str]) -> str:
        try:
            return subprocess.run(args, capture_output=True, text=True, timeout=30).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return "unavailable"

    cpu = platform.processor()
    if sys.platform == "win32":
        cpu = cmd(["powershell", "-NoProfile", "-Command",
                   "(Get-CimInstance Win32_Processor).Name; "
                   "[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB,1)"]) or cpu
    lines = [
        f"run_date: {date}",
        f"git_commit: {commit}",
        f"postgres: {version}",
        *[f"pg.{k}: {v}" for k, v in settings.items()],
        f"dsn: {db.describe_dsn(db.app_dsn())}",
        f"client: python {platform.python_version()}, psycopg {psycopg.__version__}, "
        f"libpq {psycopg.pq.version()}",
        f"os: {platform.platform()}",
        f"cpu / ram_gb: {cpu.replace(chr(10), ' / ')}",
        f"wsl kernel: {cmd(['wsl', '-e', 'uname', '-r'])}",
        f"docker: {cmd(['wsl', '-e', 'docker', 'version', '--format', '{{.Server.Version}}'])}",
        "method: app_user connection (autocommit off), one transaction per call; latency = "
        "perf_counter_ns from execute start to commit return; no warm-up; order publish_goal, "
        "register_project, validate, retire (250 each); assign_certifier and issuance setup untimed.",
    ]
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["t1-02", "t5-02-db", "all"])
    args = ap.parse_args()
    if args.command in ("t1-02", "all"):
        t1_02()
    if args.command in ("t5-02-db", "all"):
        t5_02_db()


if __name__ == "__main__":
    main()
