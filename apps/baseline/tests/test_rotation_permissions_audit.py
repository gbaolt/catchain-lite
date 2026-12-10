"""Round-robin rotation, app_user grants, and the hash-chained audit log."""

from __future__ import annotations

import psycopg
import pytest
from psycopg import sql

from catchain_baseline import audit
from catchain_baseline.misuse import CERTS, DUE, ENTITIES, MANAGER, YEAR
from catchain_baseline.registry import h32

from conftest import require_pg

require_pg()


def _assign_n(reg, entity, n):
    out = []
    for i in range(n):
        pid = reg.register_project(entity, YEAR, 100, DUE, h32(f"p{entity}{i}"))
        out.append(reg.assign_certifier(MANAGER, pid))
    return out


def test_round_robin_order(reg):
    assert _assign_n(reg, ENTITIES[1], 4) == CERTS
    assert _assign_n(reg, ENTITIES[1], 2) == CERTS[:2]


def test_round_robin_skips_affiliated_certifier(reg):
    # certifier4 is affiliated with entity1, so entity1 cycles 1,2,3,1,2,3.
    assert _assign_n(reg, ENTITIES[0], 6) == CERTS[:3] * 2


def test_skip_advances_pointer_past_skipped(reg):
    assert _assign_n(reg, ENTITIES[1], 3) == CERTS[:3]  # ptr -> certifier4
    assert _assign_n(reg, ENTITIES[0], 1) == [CERTS[0]]  # skips certifier4
    assert _assign_n(reg, ENTITIES[1], 1) == [CERTS[1]]


TABLES = ["goals", "projects", "balances", "roles", "weights", "audit_log", "retirements"]


@pytest.mark.parametrize("table", TABLES)
@pytest.mark.parametrize("stmt", [
    "INSERT INTO {} DEFAULT VALUES",
    "UPDATE {} SET {col} = {col}",
    "DELETE FROM {}",
    "TRUNCATE {}",
    "SELECT * FROM {}",
])
def test_app_user_has_no_table_privileges(ctx, table, stmt):
    col = {"goals": "year", "projects": "state", "balances": "amount", "roles": "role",
           "weights": "locked", "audit_log": "seq", "retirements": "amount"}[table]
    q = sql.SQL(stmt.replace("{col}", col)).format(sql.Identifier(table))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        ctx.app.execute(q)


def test_app_user_reads_views_and_cannot_call_internals(ctx):
    assert ctx.app.execute("SELECT count(*) FROM v_goals").fetchone()[0] == 5
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        ctx.app.execute("SELECT _audit('x', 'y', '{}'::jsonb)")


def test_audit_chain_verifies(ctx):
    ctx.owner_search_path()
    res = audit.verify_chain(ctx.owner)
    assert res.ok and res.rows > 0
    assert audit.verify_chain(ctx.owner, audit.head_anchor(ctx.owner)).ok
    assert audit.reconcile_goals(ctx.owner).ok
    # app_user can verify through the read-only view too.
    assert audit.verify_chain(ctx.app, table="v_audit_log").ok


def test_audit_log_is_append_only(ctx):
    ctx.owner_search_path()
    with pytest.raises(psycopg.errors.RaiseException, match="append-only"):
        ctx.owner.execute("UPDATE audit_log SET actor = 'x' WHERE seq = 1")


def test_audit_detects_single_mutated_row(ctx):
    ctx.owner_search_path()
    seq = ctx.owner.execute(
        "SELECT seq FROM audit_log WHERE action = 'publish_goal' ORDER BY seq LIMIT 1").fetchone()[0]
    with ctx.owner.transaction():
        ctx.owner.execute("SET LOCAL session_replication_role = replica")
        ctx.owner.execute(
            "UPDATE audit_log SET payload = jsonb_set(payload, '{target_t}', '1'::jsonb) WHERE seq = %s", (seq,))
    res = audit.verify_chain(ctx.owner)
    assert not res.ok
    assert res.first_bad_seq == seq


def test_audit_detects_deleted_row(ctx):
    ctx.owner_search_path()
    with ctx.owner.transaction():
        ctx.owner.execute("SET LOCAL session_replication_role = replica")
        ctx.owner.execute("DELETE FROM audit_log WHERE seq = 3")
    res = audit.verify_chain(ctx.owner)
    assert not res.ok and res.first_bad_seq == 4


def test_failed_call_writes_no_audit_row(ctx, reg):
    ctx.owner_search_path()
    n = ctx.owner.execute("SELECT count(*) FROM audit_log").fetchone()[0]
    with pytest.raises(Exception):
        reg.publish_goal(ENTITIES[1], YEAR, 1, h32("dup"))
    assert ctx.owner.execute("SELECT count(*) FROM audit_log").fetchone()[0] == n
