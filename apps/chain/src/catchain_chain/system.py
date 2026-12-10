"""Deploy and drive the CATchain-Lite contracts with Ape.

Shared by the pytest suites in ``apps/chain/tests`` and the experiment scripts in
``scripts/experiments``. Account layout follows the workload generator: index 0
manager (and admin), 1..4 certifiers (certifier 4 affiliated with entity 1),
5..9 entities, 10 buffer.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[4]
CHAIN_DIR = ROOT / "apps" / "chain"
WEIGHTS_JSON = ROOT / "packages" / "params" / "weights.json"

DEFAULT_OBJ = [3910, 1640, 2140, 1270, 1040]
DEFAULT_SUBJ = [2450, 1370, 1340, 1590, 3250]
DEFAULT_ALPHA = 5000
DEFAULT_BETA = 5000

SCALE = 10_000
DAY = 86_400

MANAGER, CERT1, CERT2, CERT3, CERT4 = 0, 1, 2, 3, 4
ENT1, ENT2, ENT3, ENT4, ENT5 = 5, 6, 7, 8, 9
BUFFER = 10

STATES = (
    "NONE",
    "REGISTERED",
    "ASSIGNED",
    "VALIDATED",
    "REJECTED",
    "REPORTED",
    "VERIFIED",
    "ISSUED",
    "REVOKED",
)


def h(label: str) -> bytes:
    """SHA-256 of a label, used as a stand-in document hash."""
    return hashlib.sha256(label.encode()).digest()


@dataclass(frozen=True)
class Weights:
    obj: list[int]
    subj: list[int]
    alpha: int
    beta: int

    def as_list(self) -> list[int]:
        return [*self.obj, *self.subj, self.alpha, self.beta]


def load_weights() -> Weights:
    """Weights from ``packages/params/weights.json`` (Step 2), else the Week 4 constants."""
    if WEIGHTS_JSON.is_file():
        data = json.loads(WEIGHTS_JSON.read_text())
        return Weights(
            list(data["objective_array"]),
            list(data["subjective_array"]),
            int(data["alpha"]),
            int(data["beta"]),
        )
    return Weights(DEFAULT_OBJ, DEFAULT_SUBJ, DEFAULT_ALPHA, DEFAULT_BETA)


def unpack(packed: int, n: int) -> list[int]:
    return [(packed >> (16 * k)) & 0xFFFF for k in range(n)]


def ci_reference(weights: Weights, criteria: list[int]) -> int:
    """Integer CI exactly as the contract computes it (one floor division)."""
    o = sum(w * c for w, c in zip(weights.obj, criteria[:5], strict=True))
    s = sum(w * c for w, c in zip(weights.subj, criteria[5:], strict=True))
    return (weights.alpha * o + weights.beta * s) // (SCALE * SCALE)


def ci_real(weights: Weights, criteria: list[int]) -> float:
    o = sum(w * c for w, c in zip(weights.obj, criteria[:5], strict=True))
    s = sum(w * c for w, c in zip(weights.subj, criteria[5:], strict=True))
    return (weights.alpha * o + weights.beta * s) / (SCALE * SCALE)


@dataclass
class System:
    project: Any
    accounts: list[Any]
    ci: Any
    credit: Any
    registry: Any
    weights: Weights
    deploy_receipts: dict[str, Any]
    registry_name: str = "Registry"

    @property
    def manager(self) -> Any:
        return self.accounts[MANAGER]

    def acct(self, index: int) -> Any:
        return self.accounts[index]

    def state(self, project_id: int) -> str:
        return STATES[self.registry.projects(project_id).state]


def deploy_system(
    project: Any,
    accounts: list[Any],
    weights: Weights | None = None,
    registry_name: str = "Registry",
    ci_name: str = "CredibilityIndex",
    set_weights: bool = True,
) -> System:
    """Deploy the three contracts, grant roles, add 4 certifiers, affiliate certifier 4 with entity 1."""
    weights = weights or load_weights()
    manager = accounts[MANAGER]
    receipts: dict[str, Any] = {}
    ci = getattr(project, ci_name).deploy(manager, sender=manager)
    credit = project.CarbonCredit.deploy(accounts[BUFFER], sender=manager)
    registry = getattr(project, registry_name).deploy(ci, credit, sender=manager)
    receipts["setMinter"] = credit.setMinter(registry, sender=manager)
    receipts["setRegistry"] = ci.setRegistry(registry, sender=manager)
    registry.grantRole(registry.MANAGER_ROLE(), manager, sender=manager)
    for i in (CERT1, CERT2, CERT3, CERT4):
        registry.grantRole(registry.CERTIFIER_ROLE(), accounts[i], sender=manager)
    for i in (ENT1, ENT2, ENT3, ENT4, ENT5):
        registry.grantRole(registry.ENTITY_ROLE(), accounts[i], sender=manager)
    for i in (CERT1, CERT2, CERT3, CERT4):
        receipts[f"addCertifier{i}"] = registry.addCertifier(accounts[i], sender=manager)
    receipts["setAffiliation"] = registry.setAffiliation(
        accounts[CERT4], accounts[ENT1], True, sender=manager
    )
    if set_weights:
        receipts["setWeights"] = ci.setWeights(
            weights.obj, weights.subj, weights.alpha, weights.beta, sender=manager
        )
    return System(project, accounts, ci, credit, registry, weights, receipts, registry_name)


@dataclass
class ProjectSpec:
    """Inputs of one project, in contract units (tonnes, bps)."""

    entity: int
    year: int
    expected_t: int
    baseline_t: int
    verified_t: int
    annual_t: int
    mask: int
    scores: list[int]
    on_time: bool = True
    label: str = "p"
    # Only used by the B2 ablation build: what the entity claims (on_time, disclosures).
    claimed: tuple[bool, int] | None = None


def ensure_goal(sys: System, entity: int, year: int, target_t: int, label: str = "goal") -> Any:
    if sys.registry.goals(sys.acct(entity), year).published_at != 0:
        return None
    return sys.registry.publishGoal(year, target_t, h(f"{label}-{entity}-{year}"), sender=sys.acct(entity))


def lifecycle(
    sys: System,
    spec: ProjectSpec,
    chain: Any,
    stop_after: str = "ISSUED",
    goal_target: int | None = None,
) -> tuple[int, dict[str, Any]]:
    """Drive one project to ``stop_after`` and return (id, receipts by function name)."""
    rx: dict[str, Any] = {}
    entity = sys.acct(spec.entity)
    g = ensure_goal(sys, spec.entity, spec.year, goal_target or max(spec.annual_t, 1))
    if g is not None:
        rx["publishGoal"] = g
    now = chain.pending_timestamp
    due = now + (365 * DAY if spec.on_time else 60)
    r = sys.registry.registerProject(spec.year, spec.expected_t, due, h(f"pdd-{spec.label}"), sender=entity)
    rx["registerProject"] = r
    pid = int(r.return_value)
    if stop_after == "REGISTERED":
        return pid, rx
    rx["assignCertifier"] = sys.registry.assignCertifier(pid, sender=sys.manager)
    if stop_after == "ASSIGNED":
        return pid, rx
    certifier = sys.registry.projects(pid).certifier
    cert_acct = next(a for a in sys.accounts if a.address == certifier)
    rx["validate"] = sys.registry.validate(pid, True, h(f"val-{spec.label}"), sender=cert_acct)
    if stop_after == "VALIDATED":
        return pid, rx
    if not spec.on_time:
        chain.pending_timestamp = due + 1
    if sys.registry_name == "RegistryB2":
        claim = spec.claimed or (spec.on_time, bin(spec.mask).count("1"))
        rx["submitMonitoringReport"] = sys.registry.submitMonitoringReport(
            pid, h(f"rep-{spec.label}"), spec.mask, claim[0], claim[1], sender=entity
        )
    else:
        rx["submitMonitoringReport"] = sys.registry.submitMonitoringReport(
            pid, h(f"rep-{spec.label}"), spec.mask, sender=entity
        )
    if stop_after == "REPORTED":
        return pid, rx
    rx["verifyProject"] = sys.registry.verifyProject(
        pid,
        spec.baseline_t,
        spec.verified_t,
        spec.annual_t,
        h(f"ver-{spec.label}"),
        spec.scores,
        sender=cert_acct,
    )
    if stop_after == "VERIFIED":
        return pid, rx
    rx["approveIssuance"] = sys.registry.approveIssuance(pid, sender=sys.manager)
    return pid, rx


def account_of(sys: System, address: str) -> Any:
    return next(a for a in sys.accounts if a.address == address)
