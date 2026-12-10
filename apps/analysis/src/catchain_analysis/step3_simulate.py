"""Step 3: recompute the goal path, BAU and U.S.-aligned scenarios, and entity goals.

Writes ``packages/params/scenarios/{bau,us_aligned,goals}.json``.

Entity goals (goals.json): CATchain-Lite has 5 synthetic entities (ent1..ent5, Anvil accounts
5..9). Each entity's annual target for 2027..2030 is the city goal G_t scaled down by 1,000,
``target_t = round(G_t / 1000)`` (about 9,437 t in 2027 and 8,107 t in 2030). The workload draws
``annual_t = int(target_t * U(0.9, 1.2))``, so about one third of projects meet COMP
(annual_t <= target_t), which keeps the completeness criterion informative.
"""

from __future__ import annotations

import csv
from pathlib import Path

from catchain_analysis import model
from catchain_analysis.common import EMISSIONS_CSV, SCENARIOS_DIR, write_json

GOAL_YEARS = (2027, 2028, 2029, 2030)
ENTITY_NAMES = ("ent1", "ent2", "ent3", "ent4", "ent5")
ENTITY_ACCOUNTS = (5, 6, 7, 8, 9)
GOAL_DIVISOR = 1_000
ROUND_DIGITS = 3


def load_actual(path: Path = EMISSIONS_CSV) -> dict[int, float]:
    actual: dict[int, float] = {}
    with path.open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["series"] == "actual":
                actual[int(row["year"])] = float(row["value_t"])
    if sorted(actual) != model.YEARS:
        raise ValueError("emissions_nyc.csv is missing 'actual' years; run step 1 first")
    return actual


def scenario_rows(emissions: dict[int, float], goals: dict[int, float]) -> list[dict]:
    return [
        {
            "year": y,
            "emissions_t": round(emissions[y], ROUND_DIGITS),
            "goal_t": round(goals[y], ROUND_DIGITS),
            "gap_t": round(model.tokens(emissions[y], goals[y]), ROUND_DIGITS),
            "observed": y <= model.OBSERVED_LAST_YEAR,
        }
        for y in model.YEARS
    ]


def entity_target(year: int) -> int:
    return round(model.goal(year) / GOAL_DIVISOR)


def build_goals() -> dict:
    return {
        "method": "target_t = round(G_t / 1000) for every entity; G_t from Suppl. Eq. 2 with E0 = 16,210,000 t",
        "divisor": GOAL_DIVISOR,
        "goals": [
            {"entity": name, "account": acct, "year": y, "target_t": entity_target(y)}
            for name, acct in zip(ENTITY_NAMES, ENTITY_ACCOUNTS, strict=True)
            for y in GOAL_YEARS
        ],
    }


def build_scenarios(actual: dict[int, float]) -> tuple[list[dict], list[dict], float]:
    goals = model.goal_path(actual[2005])
    r = model.bau_rate(actual)
    bau = scenario_rows(model.project_bau(actual, r), goals)
    us = scenario_rows(model.project_us(actual), goals)
    return bau, us, r


def main() -> list[Path]:
    actual = load_actual()
    bau, us, _ = build_scenarios(actual)
    return [
        write_json(SCENARIOS_DIR / "bau.json", bau),
        write_json(SCENARIOS_DIR / "us_aligned.json", us),
        write_json(SCENARIOS_DIR / "goals.json", build_goals()),
    ]


if __name__ == "__main__":
    for p in main():
        print(p)
