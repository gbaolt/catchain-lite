"""Run repository-wide checks across Python, Vyper/Ape, and Next.js workspaces."""

from __future__ import annotations

import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

TEST_SUITES: tuple[tuple[str, Path], ...] = (
    ("chain:pytest", ROOT / "apps" / "chain" / "tests"),
    ("analysis:pytest", ROOT / "apps" / "analysis" / "tests"),
    ("baseline:pytest", ROOT / "apps" / "baseline" / "tests"),
)


@dataclass(frozen=True)
class Check:
    label: str
    cmd: tuple[str, ...]
    cwd: Path = ROOT
    skip_reason: str | None = None


def _has_files(directory: Path, patterns: tuple[str, ...]) -> bool:
    if not directory.is_dir():
        return False
    return any(any(directory.rglob(pattern)) for pattern in patterns)


def _run(check: Check) -> int:
    if check.skip_reason is not None:
        print(f"==> {check.label} (SKIP: {check.skip_reason})", flush=True)
        return 0
    print(f"==> {check.label}", flush=True)
    cmd = [shutil.which(check.cmd[0]) or check.cmd[0], *check.cmd[1:]]
    result = subprocess.run(cmd, cwd=check.cwd)
    if result.returncode != 0:
        print(f"FAIL: {check.label} (exit {result.returncode})", file=sys.stderr, flush=True)
    return result.returncode


def build_checks() -> list[Check]:
    contracts_dir = ROOT / "apps" / "chain" / "contracts"
    sync_abi = ROOT / "scripts" / "sync_abi.py"

    checks: list[Check] = [
        Check("doctor", ("uv", "run", "python", "scripts/doctor.py")),
        Check(
            "chain:compile",
            ("uv", "run", "--all-packages", "ape", "compile"),
            cwd=ROOT / "apps" / "chain",
            skip_reason=None if _has_files(contracts_dir, ("*.vy",)) else "no .vy contracts yet",
        ),
    ]

    for label, tests_dir in TEST_SUITES:
        checks.append(
            Check(
                label,
                ("uv", "run", "--all-packages", "pytest", "tests"),
                cwd=tests_dir.parent,
                skip_reason=None
                if _has_files(tests_dir, ("test_*.py", "*_test.py"))
                else "no tests yet",
            )
        )

    checks.extend(
        [
            Check(
                "sync_abi",
                ("uv", "run", "--all-packages", "python", "scripts/sync_abi.py"),
                skip_reason=None if sync_abi.is_file() else "scripts/sync_abi.py not present yet",
            ),
            Check("web:typecheck", ("pnpm", "--filter", "web", "typecheck")),
            Check("web:build", ("pnpm", "--filter", "web", "build")),
        ]
    )
    return checks


def main() -> int:
    for check in build_checks():
        rc = _run(check)
        if rc != 0:
            return rc
    print("All checks passed.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
