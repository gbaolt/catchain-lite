"""Emission scenario model (Suppl. Eq. 2 goal path, BAU and U.S.-aligned projections)."""

from __future__ import annotations

from collections.abc import Mapping

YEARS = list(range(2005, 2051))
OBSERVED_LAST_YEAR = 2023
E0 = 16_210_000
E2023 = 12_590_000

GOAL_RATE_1 = 0.0123  # 2006..2020, relative to 2005
GOAL_RATE_2 = 0.0494  # 2021..2030, from 0.83 * E0
GOAL_RATE_3 = 0.0448  # 2031..2050, from 0.5 * E0

US_RATE_TO_2030 = 0.0494
US_RATE_AFTER_2030 = 0.0448


def goal(year: int, e0: float = E0) -> float:
    """Goal path G_t (the sheets' 'Baseline carbon emissions' row)."""
    if year <= 2020:
        return e0 * (1 - GOAL_RATE_1) ** (year - 2005)
    if year <= 2030:
        return 0.83 * e0 * (1 - GOAL_RATE_2) ** (year - 2020)
    return 0.5 * e0 * (1 - GOAL_RATE_3) ** (year - 2030)


def goal_path(e0: float = E0) -> dict[int, float]:
    return {y: goal(y, e0) for y in YEARS}


def mean_reduction_rate(actual: Mapping[int, float], first: int, last: int) -> float:
    """Mean of (E_{t-1} - E_t) / E_{t-1} for t = first+1 .. last (unrounded)."""
    rates = [(actual[t - 1] - actual[t]) / actual[t - 1] for t in range(first + 1, last + 1)]
    return sum(rates) / len(rates)


def bau_rate(actual: Mapping[int, float], first: int = 2005, last: int = OBSERVED_LAST_YEAR) -> float:
    return round(mean_reduction_rate(actual, first, last), 4)


def project_bau(actual: Mapping[int, float], rate: float) -> dict[int, float]:
    """Observed values through 2023, then E_t = E_{t-1} * (1 - rate)."""
    path = {y: float(actual[y]) for y in YEARS if y <= OBSERVED_LAST_YEAR}
    for y in range(OBSERVED_LAST_YEAR + 1, 2051):
        path[y] = path[y - 1] * (1 - rate)
    return path


def project_us(actual: Mapping[int, float], start_2023: float | None = None) -> dict[int, float]:
    """Observed values through 2023, then -4.94%/yr to 2030 and -4.48%/yr to 2050."""
    path = {y: float(actual[y]) for y in YEARS if y <= OBSERVED_LAST_YEAR}
    if start_2023 is not None:
        path[OBSERVED_LAST_YEAR] = float(start_2023)
    for y in range(OBSERVED_LAST_YEAR + 1, 2051):
        rate = US_RATE_TO_2030 if y <= 2030 else US_RATE_AFTER_2030
        path[y] = path[y - 1] * (1 - rate)
    return path


def tokens(emissions: float, goal_t: float) -> float:
    """Tokens for certification T_t = max(0, E_t - G_t)."""
    return max(0.0, emissions - goal_t)


def first_crossing(emissions: Mapping[int, float], goals: Mapping[int, float], start: int = 2024) -> int | None:
    """First year >= start with E_t <= G_t, or None."""
    for y in range(start, 2051):
        if emissions[y] <= goals[y]:
            return y
    return None
