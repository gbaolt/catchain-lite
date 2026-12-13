"""Reference Credibility Index (CI) math, mirroring CredibilityIndex.computeCI and approveIssuance.

All criteria, scores and weights are basis-point integers (10,000 = 1.0):

    O = sum(w_obj[i] * C[i])          (<= 10**8)
    S = sum(w_subj[j] * S[j])         (<= 10**8)
    CI = (alpha * O + beta * S) // 10**8
    reward = verified * CI // 10_000
    buffer = verified - reward

``ci_real`` is the same formula without the floor.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from catchain_analysis.common import WEIGHTS_JSON, read_json

BPS = 10_000
CI_DENOM = 10**8


@dataclass(frozen=True)
class Weights:
    objective: tuple[int, ...]
    subjective: tuple[int, ...]
    alpha: int
    beta: int


def load_weights(path=WEIGHTS_JSON) -> Weights:
    w = read_json(path)
    return Weights(tuple(w["objective_array"]), tuple(w["subjective_array"]), w["alpha"], w["beta"])


DEFAULT_WEIGHTS = Weights((3910, 1640, 2140, 1270, 1040), (2450, 1370, 1340, 1590, 3250), 5000, 5000)


@dataclass(frozen=True)
class CIResult:
    O: int
    S: int
    ci: int
    reward: int
    buffer: int


def _check(values: Sequence[int], name: str) -> None:
    if len(values) != 5:
        raise ValueError(f"{name} needs 5 values, got {len(values)}")
    for v in values:
        if not isinstance(v, int) or not 0 <= v <= BPS:
            raise ValueError(f"{name} value {v!r} outside 0..{BPS}")


def objective_sum(criteria: Sequence[int], weights: Weights = DEFAULT_WEIGHTS) -> int:
    _check(criteria, "criteria")
    return sum(w * c for w, c in zip(weights.objective, criteria, strict=True))


def subjective_sum(scores: Sequence[int], weights: Weights = DEFAULT_WEIGHTS) -> int:
    _check(scores, "scores")
    return sum(w * s for w, s in zip(weights.subjective, scores, strict=True))


def compute_ci(criteria: Sequence[int], scores: Sequence[int], weights: Weights = DEFAULT_WEIGHTS) -> int:
    o = objective_sum(criteria, weights)
    s = subjective_sum(scores, weights)
    return (weights.alpha * o + weights.beta * s) // CI_DENOM


def ci_real(criteria: Sequence[float], scores: Sequence[float], weights: Weights = DEFAULT_WEIGHTS) -> float:
    o = sum(w * c for w, c in zip(weights.objective, criteria, strict=True))
    s = sum(w * x for w, x in zip(weights.subjective, scores, strict=True))
    return (weights.alpha * o + weights.beta * s) / CI_DENOM


def split(verified_t: int, ci_bps: int) -> tuple[int, int]:
    reward = verified_t * ci_bps // BPS
    return reward, verified_t - reward


def evaluate(criteria: Sequence[int], scores: Sequence[int], verified_t: int, weights: Weights = DEFAULT_WEIGHTS) -> CIResult:
    o = objective_sum(criteria, weights)
    s = subjective_sum(scores, weights)
    ci = (weights.alpha * o + weights.beta * s) // CI_DENOM
    reward, buffer = split(verified_t, ci)
    return CIResult(o, s, ci, reward, buffer)


# --- objective criteria for a single project (no history) -----------------------------------


def single_project_criteria(
    *,
    verified_t: int,
    baseline_t: int,
    expected_t: int,
    on_time: bool,
    annual_t: int,
    target_t: int,
    disclosed: int,
) -> list[int]:
    """Criteria for a project with one monitoring report and no prior verifications.

    TIME uses one report (10,000 if on time else 0); FULF uses stats.met = stats.verified = 0.
    """
    crr = verified_t * BPS // baseline_t
    time = BPS if on_time else 0
    fulf = BPS if verified_t >= expected_t else 0
    comp = BPS if annual_t <= target_t else 0
    tran = disclosed * BPS // 6
    return [crr, time, fulf, comp, tran]
