from __future__ import annotations

import pytest

from catchain_baseline import db, misuse

PG_UP = db.is_reachable()


def require_pg() -> None:
    """Call at module level in every test module."""
    if not PG_UP:
        pytest.skip(f"PostgreSQL unreachable at {db.describe_dsn(db.owner_dsn())}", allow_module_level=True)


@pytest.fixture(scope="session")
def owner():
    conn = db.connect_owner()
    yield conn
    conn.close()


@pytest.fixture
def ctx(owner):
    """Fresh schema with the misuse fixture (roles, 4 certifiers, weights, 2027 goals)."""
    schema = db.new_schema_name("test")
    c = misuse.setup_fixture(owner, schema)
    yield c
    c.app.close()
    owner.execute("RESET search_path")
    db.drop_schema(owner, schema)


@pytest.fixture
def reg(ctx):
    return ctx.reg
