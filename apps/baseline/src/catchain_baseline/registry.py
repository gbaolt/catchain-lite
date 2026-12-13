"""Thin Python wrappers over the baseline SQL functions.

Every call runs ``SELECT fn(caller, ...)``. A SQL ``RAISE EXCEPTION`` (the
contract revert string) or a domain/type violation surfaces as
``RegistryError`` whose ``reason`` holds the message.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Sequence

import psycopg

NONE, REGISTERED, ASSIGNED, VALIDATED, REJECTED, REPORTED, VERIFIED, ISSUED, REVOKED = range(9)
STATE_NAMES = ("NONE", "REGISTERED", "ASSIGNED", "VALIDATED", "REJECTED",
               "REPORTED", "VERIFIED", "ISSUED", "REVOKED")


class RegistryError(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def h32(tag: str | bytes) -> bytes:
    """Deterministic non-zero bytes32 for a label (sha256 of the label)."""
    import hashlib

    data = tag.encode() if isinstance(tag, str) else tag
    return hashlib.sha256(data).digest()


@dataclass
class Registry:
    conn: psycopg.Connection
    now: int  # stands in for block.timestamp

    # -- plumbing ---------------------------------------------------------------
    def _call(self, fn: str, types: Sequence[str], args: Sequence[Any]) -> Any:
        placeholders = ", ".join(f"%s::{t}" for t in types)
        query = f"SELECT {fn}({placeholders})"
        try:
            row = self.conn.execute(query, list(args)).fetchone()
        except psycopg.Error as exc:
            if not self.conn.autocommit:
                self.conn.rollback()
            diag = getattr(exc, "diag", None)
            msg = (diag.message_primary if diag and diag.message_primary else str(exc)).strip()
            raise RegistryError(msg) from exc
        return row[0] if row else None

    def _t(self, now: int | None) -> int:
        return self.now if now is None else now

    # -- admin / manager --------------------------------------------------------
    def grant_role(self, caller: str, who: str, role: str, now: int | None = None) -> None:
        self._call("grant_role", ["text", "text", "text", "bigint"], [caller, who, role, self._t(now)])

    def set_weights(self, caller: str, obj: Sequence[int], subj: Sequence[int], alpha: int, beta: int,
                    now: int | None = None) -> None:
        self._call("set_weights", ["text", "integer[]", "integer[]", "integer", "integer", "bigint"],
                   [caller, list(obj), list(subj), alpha, beta, self._t(now)])

    def add_certifier(self, caller: str, c: str, now: int | None = None) -> int:
        return self._call("add_certifier", ["text", "text", "bigint"], [caller, c, self._t(now)])

    def set_affiliation(self, caller: str, c: str, e: str, b: bool, now: int | None = None) -> None:
        self._call("set_affiliation", ["text", "text", "text", "boolean", "bigint"],
                   [caller, c, e, b, self._t(now)])

    # -- entity / certifier workflow -------------------------------------------
    def publish_goal(self, caller: str, year: int, target_t: int, doc_hash: bytes,
                     now: int | None = None) -> None:
        self._call("publish_goal", ["text", "bigint", "numeric", "bytea", "bigint"],
                   [caller, year, target_t, doc_hash, self._t(now)])

    def register_project(self, caller: str, year: int, expected_t: int, due_date: int, pdd_hash: bytes,
                         now: int | None = None) -> int:
        return self._call("register_project", ["text", "bigint", "numeric", "bigint", "bytea", "bigint"],
                          [caller, year, expected_t, due_date, pdd_hash, self._t(now)])

    def assign_certifier(self, caller: str, pid: int, now: int | None = None) -> str:
        return self._call("assign_certifier", ["text", "bigint", "bigint"], [caller, pid, self._t(now)])

    def validate(self, caller: str, pid: int, ok: bool, v_hash: bytes, now: int | None = None) -> None:
        self._call("validate", ["text", "bigint", "boolean", "bytea", "bigint"],
                   [caller, pid, ok, v_hash, self._t(now)])

    def submit_monitoring_report(self, caller: str, pid: int, r_hash: bytes, mask: int,
                                 now: int | None = None) -> None:
        self._call("submit_monitoring_report", ["text", "bigint", "bytea", "integer", "bigint"],
                   [caller, pid, r_hash, mask, self._t(now)])

    def verify_project(self, caller: str, pid: int, baseline_t: int, verified_t: int, annual_t: int,
                       v_hash: bytes, scores: Sequence[int], now: int | None = None) -> list[int]:
        return self._call(
            "verify_project",
            ["text", "bigint", "numeric", "numeric", "numeric", "bytea", "integer[]", "bigint"],
            [caller, pid, baseline_t, verified_t, annual_t, v_hash, list(scores), self._t(now)])

    def approve_issuance(self, caller: str, pid: int, now: int | None = None) -> int:
        return self._call("approve_issuance", ["text", "bigint", "bigint"], [caller, pid, self._t(now)])

    def transfer(self, caller: str, frm: str, to: str, token_id: int, amount: int,
                 now: int | None = None) -> None:
        self._call("transfer", ["text", "text", "text", "bigint", "numeric", "bigint"],
                   [caller, frm, to, token_id, amount, self._t(now)])

    def retire(self, caller: str, token_id: int, amount: int, year: int, claim_hash: bytes,
               now: int | None = None) -> None:
        self._call("retire", ["text", "bigint", "numeric", "bigint", "bytea", "bigint"],
                   [caller, token_id, amount, year, claim_hash, self._t(now)])

    def certify(self, caller: str, year: int, now: int | None = None) -> int:
        return int(self._call("certify", ["text", "bigint", "bigint"], [caller, year, self._t(now)]))

    def revoke(self, caller: str, pid: int, reason: str, now: int | None = None) -> None:
        self._call("revoke", ["text", "bigint", "text", "bigint"], [caller, pid, reason, self._t(now)])

    # -- reads (views) ------------------------------------------------------------
    def project(self, pid: int) -> dict | None:
        cur = self.conn.execute("SELECT * FROM v_projects WHERE id = %s", (pid,))
        row = cur.fetchone()
        if row is None:
            return None
        return dict(zip([d.name for d in cur.description], row))

    def balance(self, account: str, token_id: int) -> int:
        row = self.conn.execute(
            "SELECT amount FROM v_balances WHERE account = %s AND token_id = %s", (account, token_id)
        ).fetchone()
        return int(row[0]) if row else 0

    def goal(self, entity: str, year: int) -> dict | None:
        cur = self.conn.execute("SELECT * FROM v_goals WHERE entity = %s AND year = %s", (entity, year))
        row = cur.fetchone()
        return dict(zip([d.name for d in cur.description], row)) if row else None
