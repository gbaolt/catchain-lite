# catchain-baseline

Centralised PostgreSQL 16 baseline (I4) for T1-02 and the DB side of T5-02.

- `sql/01_schema.sql`: tables, `uint256`/`bytes32` domains, state-machine and write-once triggers, the hash-chained `audit_log`, and read-only `v_*` views.
- `sql/02_functions.sql`: the registry operations as `SECURITY DEFINER` functions. Each takes the caller principal first and `p_now` (block.timestamp) last, and raises the same revert strings as `apps/chain/contracts`.
- `sql/03_roles.sql`: `app_user` gets `EXECUTE` on the public functions and `SELECT` on the views only.
- `src/catchain_baseline/`: `db.py` (connect, per-run schema), `registry.py` (wrappers), `audit.py` (chain verifier, anchor, goal reconciliation), `misuse.py` (T4-01..12, A1, A2).

## Start PostgreSQL (Windows + Docker in WSL2)

From Git Bash at the repo root:

```bash
# Keep a WSL session open, or the WSL VM idles out and stops the container.
MSYS_NO_PATHCONV=1 wsl -e sleep infinity &
MSYS_NO_PATHCONV=1 wsl docker compose -f "/mnt/d/UIT/Concentration Courses/Blockchain/Finale/catchain-lite/docker-compose.yml" up -d
```

WSL2 forwards port 5432 to Windows `localhost`. If it does not, set
`CATCHAIN_PG_DSN=postgresql://catchain:catchain@<wsl-ip>:5432/catchain` (`wsl hostname -I`).
`CATCHAIN_PG_APP_PASSWORD` overrides the `app_user` password (default `app_user`).

## Run

```bash
cd apps/baseline && uv run --all-packages pytest tests -q   # skips when Postgres is unreachable
uv run python scripts/experiments/baseline_experiments.py all   # from the repo root
```
