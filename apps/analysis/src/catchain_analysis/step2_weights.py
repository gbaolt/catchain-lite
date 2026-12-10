"""Step 2: convert the published AHP weights to basis points and pack them.

Writes ``packages/params/weights.json``. Each group must sum to exactly 10,000 bps; the step
raises ``ValueError`` instead of renormalising. ``packed_int`` holds 12 16-bit fields,
``sum(v_k * 2**(16*k))`` for k = 0..11 in the order obj[0..4], subj[0..4], alpha, beta.

The module also provides the AHP consistency-ratio helper used by T2-01.
"""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np

from catchain_analysis.common import WEIGHTS_JSON, WEIGHTS_SI_CSV, write_json

SCALE_BPS = 10_000
OBJECTIVE_KEYS = ("crr", "timeliness", "fulfillment", "completeness", "transparency")
SUBJECTIVE_KEYS = ("innovation", "alignment", "community", "consistency", "long_term")
DEFAULT_ALPHA = 5_000
DEFAULT_BETA = 5_000
FIELD_BITS = 16

# Saaty random consistency index by matrix order.
SAATY_RI = {1: 0.0, 2: 0.0, 3: 0.58, 4: 0.90, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49}


def read_weights_csv(path: Path = WEIGHTS_SI_CSV) -> dict[str, dict[str, float]]:
    groups: dict[str, dict[str, float]] = {"objective": {}, "subjective": {}}
    with path.open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            groups[row["type"]][row["criterion"]] = float(row["weight"])
    return groups


def to_bps(weights: dict[str, float], keys: tuple[str, ...]) -> list[int]:
    if tuple(weights) != keys:
        raise ValueError(f"criteria {tuple(weights)} do not match expected order {keys}")
    return [round(weights[k] * SCALE_BPS) for k in keys]


def check_group(values: list[int], name: str) -> None:
    if any(v < 0 or v >= 1 << FIELD_BITS for v in values):
        raise ValueError(f"{name}: value out of 16-bit range: {values}")
    total = sum(values)
    if total != SCALE_BPS:
        raise ValueError(f"{name} weights sum to {total}, expected {SCALE_BPS}")


def pack(objective: list[int], subjective: list[int], alpha: int, beta: int) -> int:
    check_group(objective, "objective")
    check_group(subjective, "subjective")
    if alpha + beta != SCALE_BPS:
        raise ValueError(f"alpha + beta = {alpha + beta}, expected {SCALE_BPS}")
    fields = [*objective, *subjective, alpha, beta]
    return sum(v << (FIELD_BITS * k) for k, v in enumerate(fields))


def unpack(packed: int) -> tuple[list[int], list[int], int, int]:
    mask = (1 << FIELD_BITS) - 1
    fields = [(packed >> (FIELD_BITS * k)) & mask for k in range(12)]
    return fields[0:5], fields[5:10], fields[10], fields[11]


def build_weights(groups: dict[str, dict[str, float]] | None = None) -> dict:
    groups = groups or read_weights_csv()
    obj = to_bps(groups["objective"], OBJECTIVE_KEYS)
    subj = to_bps(groups["subjective"], SUBJECTIVE_KEYS)
    packed = pack(obj, subj, DEFAULT_ALPHA, DEFAULT_BETA)
    return {
        "scale_bps": SCALE_BPS,
        "objective": dict(zip(OBJECTIVE_KEYS, obj, strict=True)),
        "subjective": dict(zip(SUBJECTIVE_KEYS, subj, strict=True)),
        "objective_array": obj,
        "subjective_array": subj,
        "alpha": DEFAULT_ALPHA,
        "beta": DEFAULT_BETA,
        "packed_int": str(packed),
        "packed_hex": hex(packed),
    }


# --- AHP helpers -----------------------------------------------------------------------------


def pairwise_from_weights(weights) -> np.ndarray:
    """Perfectly consistent pairwise matrix a_ij = w_i / w_j."""
    w = np.asarray(weights, dtype=float)
    return w[:, None] / w[None, :]


def principal_eigen(matrix: np.ndarray) -> tuple[float, np.ndarray]:
    vals, vecs = np.linalg.eig(matrix)
    k = int(np.argmax(vals.real))
    vec = np.abs(vecs[:, k].real)
    return float(vals[k].real), vec / vec.sum()


def consistency_ratio(matrix: np.ndarray) -> float:
    """Saaty CR = ((lambda_max - n) / (n - 1)) / RI_n. Returns 0 for n <= 2."""
    n = matrix.shape[0]
    if n <= 2:
        return 0.0
    lam, _ = principal_eigen(matrix)
    return max(0.0, (lam - n) / (n - 1)) / SAATY_RI[n]


def perturb_judgment(matrix: np.ndarray, i: int, j: int, factor: float) -> np.ndarray:
    """Multiply judgment a_ij by factor and keep reciprocity a_ji = 1 / a_ij."""
    out = matrix.copy()
    out[i, j] *= factor
    out[j, i] = 1.0 / out[i, j]
    return out


def main() -> list[Path]:
    return [write_json(WEIGHTS_JSON, build_weights())]


if __name__ == "__main__":
    for p in main():
        print(p)
