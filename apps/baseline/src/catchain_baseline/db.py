"""Connections and schema setup for the PostgreSQL baseline.

Each test or experiment run gets its own schema: ``create_schema`` drops and
recreates it, then loads ``sql/01_schema.sql``, ``02_functions.sql`` and
``03_roles.sql`` into it.
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

DEFAULT_DSN = "postgresql://catchain:catchain@localhost:5432/catchain"
APP_USER = "app_user"
SQL_DIR = Path(__file__).resolve().parents[2] / "sql"
SQL_FILES = ("01_schema.sql", "02_functions.sql", "03_roles.sql")


def owner_dsn() -> str:
    """DSN of the schema owner (the docker superuser), from CATCHAIN_PG_DSN."""
    return os.environ.get("CATCHAIN_PG_DSN", DEFAULT_DSN)


def app_dsn() -> str:
    """Same host and database as ``owner_dsn`` but logged in as app_user."""
    password = os.environ.get("CATCHAIN_PG_APP_PASSWORD", APP_USER)
    return make_conninfo(owner_dsn(), user=APP_USER, password=password)


def is_reachable(dsn: str | None = None, timeout: int = 3) -> bool:
    try:
        with psycopg.connect(dsn or owner_dsn(), connect_timeout=timeout):
            return True
    except psycopg.OperationalError:
        return False


def connect_owner(*, autocommit: bool = True) -> psycopg.Connection:
    return psycopg.connect(owner_dsn(), autocommit=autocommit, connect_timeout=5)


def connect_app(schema: str, *, autocommit: bool = True) -> psycopg.Connection:
    """Connect as app_user with ``search_path`` pinned to ``schema``."""
    return psycopg.connect(
        app_dsn(),
        autocommit=autocommit,
        connect_timeout=5,
        options=f"-c search_path={schema},public",
    )


def new_schema_name(prefix: str = "cl") -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def create_schema(owner: psycopg.Connection, schema: str, *, buffer: str = "buffer",
                  admin: str = "admin") -> str:
    """Drop and recreate ``schema`` and load the baseline into it.

    ``admin`` gets the ADMIN role and ``buffer`` becomes CarbonCredit.buffer,
    matching the constructor arguments of the contracts.
    """
    owner.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public")
    ident = sql.Identifier(schema)
    owner.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(ident))
    owner.execute(sql.SQL("CREATE SCHEMA {}").format(ident))
    owner.execute(sql.SQL("SET search_path TO {}, public").format(ident))
    try:
        for name in SQL_FILES:
            owner.execute((SQL_DIR / name).read_text(encoding="utf-8"))
        owner.execute("INSERT INTO config (key, value) VALUES ('buffer', %s)", (buffer,))
        owner.execute("INSERT INTO roles (principal, role) VALUES (%s, 'ADMIN')", (admin,))
    finally:
        owner.execute("RESET search_path")
    return schema


def drop_schema(owner: psycopg.Connection, schema: str) -> None:
    owner.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(schema)))


def server_version(conn: psycopg.Connection) -> str:
    return conn.execute("SELECT version()").fetchone()[0]


def describe_dsn(dsn: str) -> str:
    """DSN without the password, for logs."""
    parts = conninfo_to_dict(dsn)
    parts.pop("password", None)
    return make_conninfo(**parts)
