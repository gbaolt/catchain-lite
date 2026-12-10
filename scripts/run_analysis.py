"""Run analysis steps 1-3 and the workload generator, then print SHA-256 of every output.

Usage: uv run python scripts/run_analysis.py
Two runs must print identical hashes.
"""

from __future__ import annotations

import sys

from catchain_analysis import step1_clean, step2_weights, step3_simulate, workload
from catchain_analysis.common import REPO_ROOT, sha256_file


def run() -> dict[str, str]:
    paths = [*step1_clean.main(), *step2_weights.main(), *step3_simulate.main(), *workload.main()]
    return {p.relative_to(REPO_ROOT).as_posix(): sha256_file(p) for p in paths}


def main() -> int:
    for rel, digest in run().items():
        print(f"{digest}  {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
