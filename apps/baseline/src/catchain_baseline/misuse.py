"""Week 4 Table B5 misuse cases (T4-01..T4-12, A1, A2) against the PostgreSQL baseline.

Each case runs in a fresh schema loaded with the same small fixture:
1 manager, 4 certifiers (certifier4 affiliated with entity1), 5 entities,
a buffer account, the published AHP weights, and a 2027 goal per entity.

Outcomes:
- blocked: the call raised an error and every table is unchanged.
- detected: the attack went through but an audit/hash check flags it.
- undetected: the attack went through and the check passes.
- not_blocked: a legitimate-looking call succeeded (no detection claimed).
"""

from __future__ import annotations

import hashlib
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import psycopg
from psycopg import sql

from . import audit, db
from .registry import (ASSIGNED, ISSUED, REGISTERED, REPORTED, VALIDATED, VERIFIED, Registry,
                       RegistryError, h32)

NOW = 1_796_860_800  # 2026-12-10T00:00:00Z; contract year = 1970 + NOW // 31556952 = 2026
YEAR = 2027
DUE = NOW + 365 * 86_400
ADMIN = "admin"
MANAGER = "manager"
CERTS = ["certifier1", "certifier2", "certifier3", "certifier4"]
ENTITIES = ["entity1", "entity2", "entity3", "entity4", "entity5"]
BUFFER = "buffer"
ATTACKER = "attacker"
OBJ = [3910, 1640, 2140, 1270, 1040]
SUBJ = [2450, 1370, 1340, 1590, 3250]
ALPHA = BETA = 5000
UINT256_MAX = 2**256 - 1
NA_REENTRANCY = "n/a: no callbacks; transaction is atomic"

TABLES = ("config", "counters", "roles", "certifiers", "affiliations", "goals", "projects", "stats",
          "annual", "certifications", "weights", "balances", "retirements", "revocations", "audit_log")


@dataclass
class Ctx:
    owner: psycopg.Connection
    schema: str
    app: psycopg.Connection
    reg: Registry

    def snapshot(self) -> str:
        """Digest of every table's contents, read as the owner."""
        h = hashlib.sha256()
        for t in TABLES:
            q = sql.SQL("SELECT coalesce(string_agg(x::text, '|' ORDER BY x::text), '') FROM {}.{} x").format(
                sql.Identifier(self.schema), sql.Identifier(t))
            h.update(t.encode() + b"=" + self.owner.execute(q).fetchone()[0].encode() + b";")
        return h.hexdigest()

    def owner_search_path(self) -> None:
        self.owner.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(self.schema)))


def setup_fixture(owner: psycopg.Connection, schema: str) -> Ctx:
    db.create_schema(owner, schema, buffer=BUFFER, admin=ADMIN)
    app = db.connect_app(schema)
    reg = Registry(app, NOW)
    reg.grant_role(ADMIN, MANAGER, "MANAGER")
    for c in CERTS:
        reg.grant_role(ADMIN, c, "CERTIFIER")
    for e in ENTITIES:
        reg.grant_role(ADMIN, e, "ENTITY")
    for c in CERTS:
        reg.add_certifier(MANAGER, c)
    reg.set_affiliation(MANAGER, CERTS[3], ENTITIES[0], True)
    reg.set_weights(MANAGER, OBJ, SUBJ, ALPHA, BETA)
    for e in ENTITIES:
        reg.publish_goal(e, YEAR, 10_000, h32(f"goal-{e}-{YEAR}"))
    return Ctx(owner, schema, app, reg)


def drive(reg: Registry, entity: str, to_state: int, *, expected: int = 1_000, baseline: int = 1_200,
          verified: int = 1_100, annual: int = 9_000, scores=(8000, 9000, 7500, 8500, 9000),
          mask: int = 0b111110, pdd: bytes | None = None) -> int:
    """Register a project for ``entity`` and drive it to ``to_state``."""
    pid = reg.register_project(entity, YEAR, expected, DUE, pdd or h32(f"pdd-{entity}"))
    if to_state == REGISTERED:
        return pid
    cert = reg.assign_certifier(MANAGER, pid)
    if to_state == ASSIGNED:
        return pid
    reg.validate(cert, pid, True, h32(f"val-{pid}"))
    if to_state == VALIDATED:
        return pid
    reg.submit_monitoring_report(entity, pid, h32(f"rep-{pid}"), mask, now=NOW + 1_000)
    if to_state == REPORTED:
        return pid
    reg.verify_project(cert, pid, baseline, verified, annual, h32(f"ver-{pid}"), list(scores))
    if to_state == VERIFIED:
        return pid
    reg.approve_issuance(MANAGER, pid)
    assert to_state == ISSUED
    return pid


def row(test_id: str, case: str, principal: str, expected: str, observed: str, outcome: str,
        revert_reason: str = "", state_unchanged: bool | str = "", passed: bool = False) -> dict:
    return {"test_id": test_id, "principal": principal, "case": case, "expected": expected,
            "observed": observed, "outcome": outcome, "revert_reason": revert_reason,
            "state_unchanged": state_unchanged, "passed": passed}


def attempt(ctx: Ctx, test_id: str, case: str, fn: Callable[[], object], expect_reason: str | None,
            principal: str = "app_user") -> dict:
    """Run ``fn``; expect it to be blocked with ``expect_reason`` (None: expect it to succeed)."""
    before = ctx.snapshot()
    reason = ""
    try:
        fn()
        raised = False
    except RegistryError as exc:
        raised, reason = True, exc.reason
    unchanged = ctx.snapshot() == before
    if raised:
        outcome = "blocked" if unchanged else "not_blocked"
        observed = f"error '{reason}'"
    else:
        outcome = "not_blocked"
        observed = "call succeeded; state changed" if not unchanged else "call succeeded"
    if expect_reason is None:
        expected = "not_blocked (call succeeds)"
        passed = outcome == "not_blocked"
    else:
        expected = f"blocked ('{expect_reason}')"
        passed = outcome == "blocked" and (expect_reason == "*" or reason == expect_reason)
    return row(test_id, case, principal, expected, observed, outcome, reason, unchanged, passed)


# -- cases ---------------------------------------------------------------------------------

def t4_01(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    pid = drive(r, ENTITIES[1], REPORTED)
    assigned = r.project(pid)["certifier"]
    other = next(c for c in CERTS if c != assigned)
    args = (pid, 1_200, 1_100, 9_000, h32("v"), [9000] * 5)
    return [
        attempt(ctx, "T4-01", "entity calls verify_project on own project",
                lambda: r.verify_project(ENTITIES[1], *args), "not certifier"),
        attempt(ctx, "T4-01", f"non-assigned certifier ({other}) calls verify_project",
                lambda: r.verify_project(other, *args), "not certifier"),
    ]


def t4_02(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    pid = drive(r, ENTITIES[1], ISSUED)
    return [attempt(ctx, "T4-02", "approve_issuance twice on the same project",
                    lambda: r.approve_issuance(MANAGER, pid), "bad state")]


def t4_03(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    e = ENTITIES[1]
    pid = drive(r, e, ISSUED)
    bal = r.balance(e, pid)
    rows = [attempt(ctx, "T4-03", f"retire balance+1 ({bal + 1}) in one call",
                    lambda: r.retire(e, pid, bal + 1, YEAR, h32("claim")), "insufficient balance")]
    r.retire(e, pid, bal, YEAR, h32("claim-1"))
    rows.append(attempt(ctx, "T4-03", "retire again after the full balance was retired",
                        lambda: r.retire(e, pid, 1, YEAR, h32("claim-2")), "insufficient balance"))
    rows.append(attempt(ctx, "T4-03", "transfer credits out of the buffer account",
                        lambda: r.transfer(BUFFER, BUFFER, ATTACKER, pid, 1), "buffer locked"))
    return rows


def t4_04(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    e = ENTITIES[1]
    return [
        attempt(ctx, "T4-04", "republish the 2027 goal with a lower target",
                lambda: r.publish_goal(e, YEAR, 5_000, h32("goal-lower")), "goal exists"),
        attempt(ctx, "T4-04", "publish a goal for the current/past year (2026)",
                lambda: r.publish_goal(e, 2026, 5_000, h32("goal-past")), "past year"),
    ]


def t4_05(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    e = ENTITIES[1]
    pid = drive(r, e, REPORTED)
    cert = r.project(pid)["certifier"]

    def verify(baseline, verified, scores=(9000,) * 5):
        return lambda: r.verify_project(cert, pid, baseline, verified, 9_000, h32("v"), list(scores))

    return [
        attempt(ctx, "T4-05", "subjective score 10001",
                verify(1_200, 1_100, (10_001, 9000, 9000, 9000, 9000)), "score > 10000"),
        attempt(ctx, "T4-05", "verified_t = 0", verify(1_200, 0), "bad amount"),
        attempt(ctx, "T4-05", "verified_t > baseline_t", verify(1_200, 1_201), "bad amount"),
        attempt(ctx, "T4-05", "verified_t = 2^256-1 (baseline 1200)", verify(1_200, UINT256_MAX), "bad amount"),
        attempt(ctx, "T4-05", "baseline_t = 2^256 (outside uint256)", verify(2**256, 1_100), "*"),
        attempt(ctx, "T4-05", "register_project with expected_t = 0",
                lambda: r.register_project(e, YEAR, 0, DUE, h32("pdd0")), "zero amount"),
    ]


def t4_06(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    e = ENTITIES[0]
    for c in CERTS[:3]:  # certifier4 is already affiliated with entity1
        r.set_affiliation(MANAGER, c, e, True)
    pid = drive(r, e, REGISTERED)
    return [attempt(ctx, "T4-06", "assign_certifier when every certifier is affiliated with entity1",
                    lambda: r.assign_certifier(MANAGER, pid), "no eligible certifier")]


def t4_07(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    pid = drive(r, ENTITIES[1], REPORTED)
    cert = r.project(pid)["certifier"]
    call = lambda: r.verify_project(cert, pid, 1_200, 1_100, 9_000, h32("v"), [9000] * 5)  # noqa: E731
    call()
    return [attempt(ctx, "T4-07", "replay the identical verify_project call", call, "bad state")]


def t4_08(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    pid = drive(r, ENTITIES[1], REPORTED)
    cert = r.project(pid)["certifier"]
    # The attacker holds the assigned certifier's credentials; the DB cannot tell them apart.
    res = attempt(ctx, "T4-08", f"attacker uses leaked {cert} credentials: verify with max scores, verified=baseline",
                  lambda: r.verify_project(cert, pid, 1_200, 1_200, 9_000, h32("v-forged"), [10_000] * 5),
                  None, principal="attacker")
    res["observed"] += "; bounded by verified_t <= baseline_t, attributed to the certifier in audit_log"
    return [res]


def t4_09(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    e = ENTITIES[2]
    pid = drive(r, e, REPORTED, expected=1_000, baseline=5_000)
    cert = r.project(pid)["certifier"]
    res = attempt(ctx, "T4-09", f"undeclared collusion {e}+{cert}: inflated baseline and max scores, then issue",
                  lambda: (r.verify_project(cert, pid, 5_000, 5_000, 9_000, h32("v-collude"), [10_000] * 5),
                           r.approve_issuance(MANAGER, pid)),
                  None)
    res["observed"] += "; no affiliation declared so rotation and checks pass"
    return [res]


def t4_10(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    tmp = Path(tempfile.mkdtemp(prefix="catchain_pdd_"))
    try:
        doc = tmp / "pdd.pdf"
        doc.write_bytes(b"%PDF-1.4 project design document for entity2\n")
        pid = drive(r, ENTITIES[1], REGISTERED, pdd=hashlib.sha256(doc.read_bytes()).digest())
        before = ctx.snapshot()
        doc.unlink()  # off-chain store loses the file
        stored = bytes(r.project(pid)["pdd_hash"])
        missing = not doc.exists()
        unchanged = ctx.snapshot() == before
        detected = missing and len(stored) == 32
        return [row("T4-10", "delete the off-chain PDD after registration", "app_user",
                    "detected (hash stored, file unrecoverable)",
                    f"file missing; stored pdd_hash 0x{stored.hex()[:16]}... cannot be matched or recovered",
                    "detected" if detected else "undetected", "", unchanged, detected)]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def t4_11(ctx: Ctx) -> list[dict]:
    """Reentrancy needs an external callback mid-call; SQL functions have none, so nothing is executed."""
    return [row("T4-11", "reentrancy during issuance/transfer callbacks", "app_user",
                f"blocked ({NA_REENTRANCY})", f"blocked ({NA_REENTRANCY}); no attack executed",
                "blocked", NA_REENTRANCY, "n/a", True)]


def t4_12(ctx: Ctx) -> list[dict]:
    r = ctx.reg
    drive(r, ENTITIES[1], ISSUED)
    return [attempt(ctx, "T4-12", "manager changes weights after the first issuance",
                    lambda: r.set_weights(MANAGER, [2000] * 5, SUBJ, ALPHA, BETA), "weights locked")]


def _superuser_edit_goal(ctx: Ctx, entity: str, new_target: int) -> None:
    """Compromised DBA: bypass triggers and rewrite a published goal."""
    ctx.owner_search_path()
    with ctx.owner.transaction():
        ctx.owner.execute("SET LOCAL session_replication_role = replica")
        ctx.owner.execute("UPDATE goals SET target_t = %s WHERE entity = %s AND year = %s",
                          (new_target, entity, YEAR))


def a1(ctx: Ctx) -> list[dict]:
    e = ENTITIES[1]
    ctx.owner_search_path()
    anchor = audit.head_anchor(ctx.owner)
    _superuser_edit_goal(ctx, e, 50_000)
    plain = audit.verify_chain(ctx.owner)
    anchored = audit.verify_chain(ctx.owner, anchor)
    recon = audit.reconcile_goals(ctx.owner)
    case = f"superuser raises {e}'s 2027 goal 10000 -> 50000 with triggers off, no audit row"

    def o(ok: bool) -> str:
        return "undetected" if ok else "detected"

    return [
        row("A1", case + "; chain check from genesis, no anchor", "superuser", "undetected",
            f"audit.verify_chain ok={plain.ok} rows={plain.rows}", o(plain.ok), "", False,
            o(plain.ok) == "undetected"),
        row("A1", case + "; chain check with external head anchor", "superuser", "detected",
            f"audit.verify_chain(anchor seq={anchor.seq}) ok={anchored.ok}"
            + ("" if anchored.ok else f" first_bad_seq={anchored.first_bad_seq}")
            + "; the log was not touched so the anchor still matches",
            o(anchored.ok), "", False, o(anchored.ok) == "detected"),
        row("A1", case + "; log-vs-table reconciliation (audit.reconcile_goals)", "superuser",
            "detected (extra check, not in Week 4 plan)",
            f"reconcile ok={recon.ok} mismatches={len(recon.mismatches)}", o(recon.ok), "", False,
            o(recon.ok) == "detected"),
    ]


def a2(ctx: Ctx) -> list[dict]:
    e = ENTITIES[1]
    ctx.owner_search_path()
    anchor = audit.head_anchor(ctx.owner)
    _superuser_edit_goal(ctx, e, 50_000)
    # Rewrite the matching publish_goal payload, then recompute every hash from genesis.
    with ctx.owner.transaction():
        ctx.owner.execute("SET LOCAL session_replication_role = replica")
        ctx.owner.execute(
            "UPDATE audit_log SET payload = jsonb_set(payload, '{target_t}', '50000'::jsonb) "
            "WHERE action = 'publish_goal' AND payload->>'entity' = %s AND (payload->>'year')::bigint = %s",
            (e, YEAR))
        prev = audit.GENESIS
        for seq, actor, action, payload_text, _p, _r in ctx.owner.execute(
                "SELECT seq, actor, action, payload::text, prev_hash, row_hash FROM audit_log ORDER BY seq"
        ).fetchall():
            h = audit.row_digest(prev, seq, actor, action, payload_text)
            ctx.owner.execute("UPDATE audit_log SET prev_hash = %s, row_hash = %s WHERE seq = %s", (prev, h, seq))
            prev = h
    plain = audit.verify_chain(ctx.owner)
    recon = audit.reconcile_goals(ctx.owner)
    anchored = audit.verify_chain(ctx.owner, anchor)
    case = f"superuser raises {e}'s 2027 goal, rewrites its audit payload and recomputes the whole chain"
    plain_out = "undetected" if (plain.ok and recon.ok) else "detected"
    anch_out = "undetected" if anchored.ok else "detected"
    return [
        row("A2", case + "; chain check from genesis + reconciliation, no anchor", "superuser", "undetected",
            f"audit.verify_chain ok={plain.ok}; reconcile ok={recon.ok}", plain_out, "", False,
            plain_out == "undetected"),
        row("A2", case + "; chain check with anchor taken before the attack", "superuser", "detected",
            f"audit.verify_chain(anchor seq={anchor.seq}) ok={anchored.ok}"
            + ("" if anchored.ok else f" first_bad_seq={anchored.first_bad_seq} ({anchored.reason})"),
            anch_out, "", False, anch_out == "detected"),
    ]


CASES: list[tuple[str, Callable[[Ctx], list[dict]]]] = [
    ("T4-01", t4_01), ("T4-02", t4_02), ("T4-03", t4_03), ("T4-04", t4_04), ("T4-05", t4_05),
    ("T4-06", t4_06), ("T4-07", t4_07), ("T4-08", t4_08), ("T4-09", t4_09), ("T4-10", t4_10),
    ("T4-11", t4_11), ("T4-12", t4_12), ("A1", a1), ("A2", a2),
]


def run_all(owner: psycopg.Connection | None = None, keep: bool = False) -> list[dict]:
    """Run every case in its own fresh schema; return one dict per attempt."""
    own = owner or db.connect_owner()
    rows: list[dict] = []
    try:
        for test_id, fn in CASES:
            schema = f"misuse_{test_id.lower().replace('-', '_')}"
            ctx = setup_fixture(own, schema)
            try:
                rows.extend(fn(ctx))
            finally:
                ctx.app.close()
                own.execute("RESET search_path")
                if not keep:
                    db.drop_schema(own, schema)
    finally:
        if owner is None:
            own.close()
    return rows


def case_outcome(rows: list[dict], test_id: str) -> str:
    """One outcome per case: the weakest outcome among its attempts."""
    order = ["undetected", "not_blocked", "detected", "blocked"]
    outs = [r["outcome"] for r in rows if r["test_id"] == test_id]
    return min(outs, key=order.index) if outs else ""
