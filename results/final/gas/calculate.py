"""Recompute the T5 evidence offline. Only writes files beside this script."""

import hashlib
import json
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "scripts/results"))
from tables import RAW, WORKLOAD, lifecycle_trace, read  # noqa: E402

block = json.loads((HERE / "block.json").read_bytes())
candles = json.loads((HERE / "eth-usd.json").read_bytes(), parse_float=Decimal)
day = datetime(2026, 12, 10, tzinfo=timezone.utc)
assert block["timestamp"].startswith(day.date().isoformat())
(close,) = [row[4] for row in candles if row[0] == day.timestamp()]
gas_used = int(block["gas_used"])
fees = int(block["transaction_fees"])
assert fees == int(block["base_fee_per_gas"]) * gas_used + int(block["priority_fee"])
gwei = Decimal(fees) / gas_used / 10**9

trace = lifecycle_trace(read("T5-01_gas.csv"), read("T5-03_lifecycle.csv"))
assert len(trace) == 40 and set(trace.input_size) == {1, 10, 100, 1000}
trace.to_csv(HERE / "trace.csv", index=False, lineterminator="\n")
totals = trace.groupby("input_size").agg(projects=("call", "size"), gas=("sum_gas", "sum"),
                                         verified_t=("verified_t", "sum"))
totals["mean_gas"] = totals.gas / totals.projects
totals["gwei_per_gas"] = gwei
totals["usd_per_eth"] = close
totals["usd"] = [Decimal(int(g)) * gwei * Decimal("1e-9") * close for g in totals.gas]
totals["usd_per_verified_t"] = totals.usd / totals.verified_t
totals.to_csv(HERE / "cost.csv", lineterminator="\n")

inputs = [HERE / "block.json", HERE / "eth-usd.json", RAW / "T5-01_gas.csv",
          RAW / "T5-03_lifecycle.csv", WORKLOAD, ROOT / "scripts/experiments/chain_experiments.py",
          ROOT / "apps/chain/contracts/Registry.vy"]
for path in inputs:
    print(hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest(), path.relative_to(ROOT).as_posix(), sep="  ")
