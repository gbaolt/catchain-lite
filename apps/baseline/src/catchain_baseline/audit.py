"""Standalone verifier for the SHA-256 hash-chained ``audit_log``.

The verifier recomputes every link in Python from the stored columns:

    row_hash = sha256(prev_hash || utf8(f"{seq}|{actor}|{action}|{payload::text}"))

starting from a 32-byte zero genesis ``prev_hash``. ``payload::text`` is the
canonical jsonb rendering produced by PostgreSQL's type output function.

An optional external anchor ``(seq, row_hash)``, copied out of the database
earlier, catches an attacker who rewrites rows and recomputes the whole chain:
such a chain is internally consistent from genesis, but its hash at the
anchored seq no longer matches.

``reconcile_goals`` replays ``publish_goal`` entries and compares them with the
``goals`` table, which catches a direct table edit that bypassed the log.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field

import psycopg

GENESIS = bytes(32)


@dataclass(frozen=True)
class Anchor:
    seq: int
    row_hash: bytes


@dataclass
class AuditResult:
    ok: bool
    rows: int
    first_bad_seq: int | None = None
    reason: str = ""


@dataclass
class ReconcileResult:
    ok: bool
    mismatches: list[dict] = field(default_factory=list)


def row_digest(prev_hash: bytes, seq: int, actor: str, action: str, payload_text: str) -> bytes:
    return hashlib.sha256(prev_hash + f"{seq}|{actor}|{action}|{payload_text}".encode("utf-8")).digest()


def _rows(conn: psycopg.Connection, table: str):
    return conn.execute(
        f"SELECT seq, actor, action, payload::text, prev_hash, row_hash FROM {table} ORDER BY seq"
    ).fetchall()


def head_anchor(conn: psycopg.Connection, table: str = "audit_log") -> Anchor | None:
    row = conn.execute(f"SELECT seq, row_hash FROM {table} ORDER BY seq DESC LIMIT 1").fetchone()
    return Anchor(int(row[0]), bytes(row[1])) if row else None


def verify_chain(conn: psycopg.Connection, anchor: Anchor | None = None,
                 table: str = "audit_log") -> AuditResult:
    """Walk the chain from genesis; optionally check an external anchor."""
    rows = _rows(conn, table)
    prev = GENESIS
    seen: dict[int, bytes] = {}
    for seq, actor, action, payload_text, prev_hash, row_hash in rows:
        prev_hash, row_hash = bytes(prev_hash), bytes(row_hash)
        if prev_hash != prev:
            return AuditResult(False, len(rows), seq, "prev_hash does not link to previous row")
        if row_digest(prev_hash, seq, actor, action, payload_text) != row_hash:
            return AuditResult(False, len(rows), seq, "row_hash does not match row contents")
        seen[seq] = row_hash
        prev = row_hash
    if anchor is not None:
        stored = seen.get(anchor.seq)
        if stored is None:
            return AuditResult(False, len(rows), anchor.seq, "anchored row missing")
        if stored != anchor.row_hash:
            return AuditResult(False, len(rows), anchor.seq, "row_hash differs from external anchor")
    return AuditResult(True, len(rows))


def reconcile_goals(conn: psycopg.Connection, log_table: str = "audit_log",
                    goals_table: str = "goals") -> ReconcileResult:
    """Compare the goals table with the goals the audit log says were published."""
    logged: dict[tuple[str, int], dict] = {}
    for (payload,) in conn.execute(
        f"SELECT payload FROM {log_table} WHERE action = 'publish_goal' ORDER BY seq"
    ).fetchall():
        p = payload if isinstance(payload, dict) else json.loads(payload)
        logged[(p["entity"], int(p["year"]))] = {"target_t": int(p["target_t"]), "doc_hash": p["doc_hash"]}
    current: dict[tuple[str, int], dict] = {}
    for entity, year, target_t, doc_hash in conn.execute(
        f"SELECT entity, year, target_t, doc_hash FROM {goals_table}"
    ).fetchall():
        current[(entity, int(year))] = {"target_t": int(target_t), "doc_hash": "0x" + bytes(doc_hash).hex()}
    mismatches = []
    for key in sorted(set(logged) | set(current)):
        if logged.get(key) != current.get(key):
            mismatches.append({"goal": key, "log": logged.get(key), "table": current.get(key)})
    return ReconcileResult(not mismatches, mismatches)
