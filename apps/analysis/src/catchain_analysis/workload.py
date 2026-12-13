"""Synthetic project workloads for the on-chain and baseline runs.

``generate(n, seed)`` uses one ``numpy.random.default_rng(seed)`` per file. Draw order:

1. ``entities = rng.integers(0, 5, size=n)`` (all projects at once; T1-04 reuses this draw),
2. then, per project in id order: year, expected_t, baseline factor, p, l, on_time, disclosed,
   mask bit permutation, 5 scores, annual factor.

Account indices refer to Anvil default accounts 0..10: manager 0, certifiers 1..4, entities
5..9, buffer 10. Certifier account 4 is affiliated with entity account 5 (ent1).
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np

from catchain_analysis.common import SCENARIOS_DIR, SEEDS_JSON, write_json
from catchain_analysis.step3_simulate import ENTITY_ACCOUNTS, GOAL_YEARS, entity_target

WORKLOAD_SEED = 355
SIZES = (10, 100, 1000)
ACCOUNTS = {
    "manager": 0,
    "certifiers": [1, 2, 3, 4],
    "entities": list(ENTITY_ACCOUNTS),
    "buffer": 10,
    "affiliations": [[4, 5]],
}
N_DISCLOSURE_BITS = 6


def _hash(prefix: str, pid: int) -> str:
    return "0x" + hashlib.sha256(f"{prefix}_{pid}".encode()).hexdigest()


def draw_entities(rng: np.random.Generator, n: int) -> list[int]:
    """Entity account index per project (first draw of the generator)."""
    return [ENTITY_ACCOUNTS[i] for i in rng.integers(0, len(ENTITY_ACCOUNTS), size=n)]


def goals_list() -> list[dict]:
    return [{"entity": acct, "year": y, "target_t": entity_target(y)} for acct in ENTITY_ACCOUNTS for y in GOAL_YEARS]


def generate(n: int, seed: int = WORKLOAD_SEED) -> dict:
    rng = np.random.default_rng(seed)
    entities = draw_entities(rng, n)
    targets = {(g["entity"], g["year"]): g["target_t"] for g in goals_list()}
    projects = []
    for pid, entity in enumerate(entities, start=1):
        year = int(rng.integers(GOAL_YEARS[0], GOAL_YEARS[-1] + 1))
        expected = int(rng.integers(500, 5001))
        baseline = int(expected * rng.uniform(1.0, 1.3))
        p = rng.uniform(0.05, 0.20)
        leak = rng.uniform(0.0, 0.05)
        verified = max(1, int(baseline * (1 - p - leak)))
        on_time = bool(rng.random() < 0.8)
        disclosed = int(rng.binomial(N_DISCLOSURE_BITS, 0.9))
        bits = rng.permutation(N_DISCLOSURE_BITS)[:disclosed]
        mask = int(sum(1 << int(b) for b in bits))
        scores = [int(s) for s in rng.integers(5000, 10001, size=5)]
        annual = int(targets[(entity, year)] * rng.uniform(0.9, 1.2))
        projects.append(
            {
                "id": pid,
                "entity": entity,
                "year": year,
                "expected_t": expected,
                "baseline_t": baseline,
                "verified_t": verified,
                "on_time": on_time,
                "disclosed": disclosed,
                "mask": mask,
                "scores": scores,
                "annual_t": annual,
                "pdd_hash": _hash("pdd", pid),
                "v_hash": _hash("val", pid),
                "r_hash": _hash("rep", pid),
            }
        )
    return {"seed": seed, "n": n, "accounts": ACCOUNTS, "goals": goals_list(), "projects": projects}


SEEDS = {
    "workload": WORKLOAD_SEED,
    "gas_variation": list(range(10)),
    "monte_carlo_start": 1000,
    "monte_carlo_count": 1000,
    "hypothesis": 355,
}


def main() -> list[Path]:
    paths = [write_json(SCENARIOS_DIR / f"workload_N{n}.json", generate(n)) for n in SIZES]
    paths.append(write_json(SEEDS_JSON, SEEDS))
    return paths


if __name__ == "__main__":
    for p in main():
        print(p)
