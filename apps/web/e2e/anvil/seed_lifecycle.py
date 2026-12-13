"""Seed a running Anvil node with the T6-01 lifecycle and write reconciliation evidence.

    uv run --package catchain-chain python apps/web/e2e/anvil/seed_lifecycle.py \
        --rpc http://127.0.0.1:8545 --deployment apps/chain/deployments/31337.json \
        --evidence apps/web/e2e/.artifacts/anvil-evidence.json

run-loaded.mjs starts Anvil and calls this; it is not meant to start a node itself.

The workload repeats one run of T6-01 (scripts/experiments/chain_experiments.py:394):
10 projects from workload_N10.json, the first rejected at validation, 4 half
retirements, 2 entity-year certifications and 1 revocation of the last issuance.
The T6-01 checks then run against the logs this script reads itself.

The totals in the evidence file come from raw eth_getLogs over plain JSON-RPC and
by-hand decoding of each event's data words. They share no code with Ape's event
decoding or with the web reader, so the browser is compared against an
independent sum.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

from eth_utils import keccak

ROOT = Path(__file__).resolve().parents[4]
CHAIN_DIR = ROOT / "apps" / "chain"
PARAMS = ROOT / "packages" / "params"
LABEL_PREFIX = "e2e-1"  # T6-01 labels run 1 projects e2e-1-<k>

# topic0 signature -> names of the non-indexed fields, in data order.
EVENTS = {
    "ProjectRegistered": ("ProjectRegistered(uint256,address,uint256,uint256,bytes32)", ["year", "expected_t", "pdd_hash"]),
    "CreditsIssued": ("CreditsIssued(uint256,address,uint256,uint256,uint256,uint256)", ["ci_bps", "reward", "buffer", "serial_start"]),
    "Revoked": ("Revoked(uint256,uint256,uint256,bytes32)", ["burned", "from_buffer", "reason"]),
    "Certified": ("Certified(address,uint256,uint256,uint256)", ["gap", "retired"]),
    "Retired": ("Retired(address,uint256,uint256,uint256,bytes32)", ["amount", "year", "claim_hash"]),
}


def rpc(url: str, method: str, params: list) -> object:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as res:
        reply = json.loads(res.read())
    if "error" in reply:
        raise RuntimeError(f"{method} failed: {reply['error']}")
    return reply["result"]


def get_logs(url: str, address: str, event: str, from_block: int, to_block: int) -> list[dict]:
    """Every log of one event at one address, decoded by hand, in chain order."""
    signature, fields = EVENTS[event]
    raw = rpc(url, "eth_getLogs", [{
        "address": address,
        "topics": ["0x" + keccak(text=signature).hex()],
        "fromBlock": hex(from_block),
        "toBlock": hex(to_block),
    }])
    logs = []
    for entry in raw:
        data = bytes.fromhex(entry["data"][2:])
        words = [data[i:i + 32] for i in range(0, len(data), 32)]
        decoded = {name: int.from_bytes(word, "big") for name, word in zip(fields, words, strict=True)}
        decoded["topics"] = entry["topics"]
        decoded["block"] = int(entry["blockNumber"], 16)
        decoded["tx"] = entry["transactionHash"]
        decoded["tx_index"] = int(entry["transactionIndex"], 16)
        decoded["log_index"] = int(entry["logIndex"], 16)
        logs.append(decoded)
    return sorted(logs, key=lambda e: (e["block"], e["tx_index"], e["log_index"]))


def independent_sums(url: str, registry: str, credit: str, start: int, end: int) -> dict:
    reg = {e: get_logs(url, registry, e, start, end) for e in ("ProjectRegistered", "CreditsIssued", "Revoked", "Certified")}
    retired = get_logs(url, credit, "Retired", start, end)
    reward = sum(e["reward"] for e in reg["CreditsIssued"])
    buffer = sum(e["buffer"] for e in reg["CreditsIssued"])
    retired_sum = sum(e["amount"] for e in retired)
    burned = sum(e["burned"] for e in reg["Revoked"])
    from_buffer = sum(e["from_buffer"] for e in reg["Revoked"])
    gross = reward + buffer
    return {
        "counts": {
            "ProjectRegistered": len(reg["ProjectRegistered"]),
            "CreditsIssued": len(reg["CreditsIssued"]),
            "Revoked": len(reg["Revoked"]),
            "Retired": len(retired),
            "Certified": len(reg["Certified"]),
        },
        "totals": {
            "gross": gross,
            "reward": reward,
            "buffer": buffer,
            "retired": retired_sum,
            "revokedBurned": burned,
            "revokedFromBuffer": from_buffer,
            "outstanding": gross - retired_sum - burned - from_buffer,
        },
        "registered": [
            {"id": int(e["topics"][1], 16), "pddHash": "0x" + e["pdd_hash"].to_bytes(32, "big").hex()}
            for e in reg["ProjectRegistered"]
        ],
        "issued": [int(e["topics"][1], 16) for e in reg["CreditsIssued"]],
        "issuances": [
            {"id": int(e["topics"][1], 16), "reward": e["reward"], "buffer": e["buffer"], "ciBps": e["ci_bps"]}
            for e in reg["CreditsIssued"]
        ],
        "revoked": [int(e["topics"][1], 16) for e in reg["Revoked"]],
    }


def run_workload(rpc_url: str) -> dict:
    """One T6-01 run (chain_experiments.py:394-449) against the node at rpc_url."""
    os.chdir(CHAIN_DIR)  # Ape reads ape-config.yaml from the working directory
    from ape import Project, accounts, chain, networks
    from catchain_chain.system import ProjectSpec, account_of, deploy_system, h, lifecycle

    with networks.ethereum.local.use_provider("foundry", provider_settings={"host": rpc_url}):
        a = list(accounts.test_accounts)
        work = json.loads((PARAMS / "scenarios" / "workload_N10.json").read_text())
        goals = {(g["entity"], g["year"]): g["target_t"] for g in work["goals"]}

        start_block = chain.blocks.head.number
        sysm = deploy_system(Project(CHAIN_DIR), a)
        reg, credit = sysm.registry, sysm.credit
        for (e, y), target in sorted(goals.items()):
            reg.publishGoal(y, target, h(f"goal-{e}-{y}"), sender=a[e])
        issued, rejected, verified_sum = [], [], 0
        for k, wp in enumerate(work["projects"]):
            spec = ProjectSpec(entity=wp["entity"], year=wp["year"], expected_t=wp["expected_t"], baseline_t=wp["baseline_t"],
                               verified_t=wp["verified_t"], annual_t=wp["annual_t"], mask=wp["mask"], scores=wp["scores"],
                               on_time=True, label=f"{LABEL_PREFIX}-{k}")
            if k == 0:  # one project is rejected at validation
                pid, _ = lifecycle(sysm, spec, chain, stop_after="ASSIGNED")
                cert = account_of(sysm, reg.projects(pid).certifier)
                reg.validate(pid, False, h("reject"), sender=cert)
                rejected.append(pid)
                continue
            pid, _ = lifecycle(sysm, spec, chain)
            issued.append((pid, wp))
            verified_sum += wp["verified_t"]

        for pid, wp in issued[:4]:
            ent = a[wp["entity"]]
            credit.retire(pid, max(1, credit.balanceOf(ent, pid) // 2), wp["year"], h(f"claim-{pid}"), sender=ent)
        certs = 0
        for pid, wp in issued:
            if certs == 2:
                break
            ent, year = a[wp["entity"]], wp["year"]
            gap = max(0, reg.annual(ent, year) - goals[(wp["entity"], year)])
            have = credit.retired_for(ent, year)
            if have < gap:
                bal = credit.balanceOf(ent, pid)
                if bal < gap - have:
                    continue
                credit.retire(pid, gap - have, year, h(f"cert-{pid}"), sender=ent)
            if not reg.certified(ent, year):
                reg.certify(year, sender=ent)
                certs += 1
        revoked_pid = issued[-1][0]
        reg.revoke(revoked_pid, h("audit"), sender=sysm.manager)

        return {
            "start_block": start_block,
            # Anvil automines one transaction per block, so the first deploy lands right after start.
            "deploy_block": start_block + 1,
            "end_block": chain.blocks.head.number,
            "registry": reg.address,
            "carbonCredit": credit.address,
            "credibilityIndex": sysm.ci.address,
            "manager": sysm.manager.address,
            "verified_sum": verified_sum,
            "state_minted": sum(credit.minted(pid) for pid, _ in issued),
            "pdd_ok_by_state": all(
                bytes(reg.projects(pid).pdd_hash) == h(f"pdd-{LABEL_PREFIX}-{k}")
                for k, pid in enumerate([rejected[0], *[p for p, _ in issued]])
            ),
            "rejected": rejected,
        }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rpc", default="http://127.0.0.1:8545")
    ap.add_argument("--deployment", type=Path, required=True)
    ap.add_argument("--evidence", type=Path, required=True)
    args = ap.parse_args()

    run = run_workload(args.rpc)
    sums = independent_sums(args.rpc, run["registry"], run["carbonCredit"], run["deploy_block"], run["end_block"])
    head = rpc(args.rpc, "eth_getBlockByNumber", [hex(run["end_block"]), False])
    if rpc(args.rpc, "eth_getCode", [run["credibilityIndex"], hex(run["start_block"])]) != "0x":
        sys.exit("the contracts predate the start block; the deploy block would be wrong")
    if int(rpc(args.rpc, "eth_blockNumber", []), 16) != run["end_block"]:
        sys.exit("the node mined past the end block; the browser would read a different range")

    counts, totals = sums["counts"], sums["totals"]
    pdd_ok_by_logs = all(
        r["pddHash"] == "0x" + hashlib.sha256(f"pdd-{LABEL_PREFIX}-{k}".encode()).hexdigest()
        for k, r in enumerate(sums["registered"])
    )
    # The T6-01 checks (chain_experiments.py:476), on this script's own log sums.
    checks = [
        ("ProjectRegistered events", 10, counts["ProjectRegistered"]),
        ("CreditsIssued events", 9, counts["CreditsIssued"]),
        ("Revoked events", 1, counts["Revoked"]),
        ("Retired events >= 4", True, counts["Retired"] >= 4),
        ("Certified events", 2, counts["Certified"]),
        ("sum minted (events) == sum verified_t", run["verified_sum"], totals["gross"]),
        ("sum minted (events) == sum minted (state)", run["state_minted"], totals["gross"]),
        ("pdd hashes match documents (logs)", True, pdd_ok_by_logs),
        ("pdd hashes match documents (state)", True, run["pdd_ok_by_state"]),
    ]
    check_rows = [{"name": n, "expected": e, "observed": o, "passed": e == o} for n, e, o in checks]

    evidence = {
        "chainId": int(rpc(args.rpc, "eth_chainId", []), 16),
        "rpc": args.rpc,
        "registry": run["registry"],
        "carbonCredit": run["carbonCredit"],
        "credibilityIndex": run["credibilityIndex"],
        "manager": run["manager"],
        "startBlock": run["start_block"],
        "deployBlock": run["deploy_block"],
        "endBlock": run["end_block"],
        "endBlockHash": head["hash"],
        "labelPrefix": LABEL_PREFIX,
        "rejected": [str(p) for p in run["rejected"]],
        "revoked": [str(p) for p in sums["revoked"]],
        "issued": [str(p) for p in sums["issued"]],
        "issuances": [{k: str(v) for k, v in i.items()} for i in sums["issuances"]],
        "registered": [{"id": str(r["id"]), "pddHash": r["pddHash"]} for r in sums["registered"]],
        "counts": counts,
        # Strings: the browser keeps these as bigint, JSON numbers would round past 2^53.
        "totals": {k: str(v) for k, v in totals.items()},
        "checks": check_rows,
    }
    args.evidence.parent.mkdir(parents=True, exist_ok=True)
    args.evidence.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")

    deployment = {
        "chainId": evidence["chainId"],
        "registry": run["registry"],
        "carbonCredit": run["carbonCredit"],
        "credibilityIndex": run["credibilityIndex"],
        "deployBlock": run["deploy_block"],
    }
    args.deployment.parent.mkdir(parents=True, exist_ok=True)
    args.deployment.write_text(json.dumps(deployment, indent=2) + "\n", encoding="utf-8")

    for row in check_rows:
        print(f"{'PASS' if row['passed'] else 'FAIL'}  {row['name']}: expected {row['expected']}, observed {row['observed']}")
    print(f"blocks {run['start_block']}..{run['end_block']} (deploy {run['deploy_block']}), gross {totals['gross']}")
    if not all(r["passed"] for r in check_rows):
        sys.exit("T6-01 checks failed")


if __name__ == "__main__":
    main()
