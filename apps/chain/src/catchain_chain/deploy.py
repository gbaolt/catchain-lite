"""Explicit, journaled deployment of the production contracts to Sepolia or local Anvil.

Run from the repository root with ``uv run --package catchain-chain python -m
catchain_chain.deploy --config apps/chain/sepolia.json``. Without --broadcast
this only compiles and checks inputs, chain, account, fees and funds.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from importlib.metadata import version
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import rlp
from eth_utils import is_address, keccak, to_canonical_address, to_checksum_address

from catchain_chain.system import CHAIN_DIR, Weights, load_weights

SEPOLIA = 11155111
LOCAL = 31337


class DeploymentError(ValueError):
    """An operator-facing error whose message contains no provider secrets."""


def address(value: Any) -> str:
    if not isinstance(value, str) or not is_address(value) or int(value, 16) == 0:
        raise DeploymentError("Roles must contain nonzero Ethereum addresses")
    normalized = to_checksum_address(value)
    body = value.removeprefix("0x").removeprefix("0X")
    if body != body.lower() and body != body.upper() and body != normalized[2:]:
        raise DeploymentError("Invalid mixed-case Ethereum address checksum")
    return normalized


def load_roles(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    required = {"manager", "buffer", "certifiers", "entities", "affiliations"}
    if not isinstance(data, dict) or set(data) != required:
        raise DeploymentError(f"Role config must contain exactly {sorted(required)}")
    roles = {"manager": address(data["manager"]), "buffer": address(data["buffer"])}
    for name in ("certifiers", "entities"):
        values = data[name]
        if not isinstance(values, list) or not values:
            raise DeploymentError(f"{name} must be a nonempty address list")
        roles[name] = [address(v) for v in values]
    if len(roles["certifiers"]) > 16:
        raise DeploymentError("Registry supports at most 16 certifiers")
    all_roles = [roles["manager"], roles["buffer"], *roles["certifiers"], *roles["entities"]]
    if len(set(all_roles)) != len(all_roles):
        raise DeploymentError("Role addresses must be distinct, including within each list")
    if not isinstance(data["affiliations"], list):
        raise DeploymentError("affiliations must be a list of certifier/entity pairs")
    pairs = set()
    for pair in data["affiliations"]:
        if not isinstance(pair, dict) or set(pair) != {"certifier", "entity"}:
            raise DeploymentError("Each affiliation needs exactly certifier and entity")
        c, e = address(pair["certifier"]), address(pair["entity"])
        if c not in roles["certifiers"] or e not in roles["entities"] or (c, e) in pairs:
            raise DeploymentError("Affiliations must be unique pairs of configured role addresses")
        pairs.add((c, e))
    for entity in roles["entities"]:
        if all((c, entity) in pairs for c in roles["certifiers"]):
            raise DeploymentError(f"No eligible certifier for entity {entity}")
    roles["affiliations"] = [{"certifier": c, "entity": e} for c, e in sorted(pairs)]
    return roles


def validate_weights(weights: Weights) -> None:
    values = weights.as_list()
    if (
        len(weights.obj) != 5
        or len(weights.subj) != 5
        or any(type(v) is not int or not 0 <= v <= 10000 for v in values)
        or sum(weights.obj) != 10000
        or sum(weights.subj) != 10000
        or weights.alpha + weights.beta != 10000
    ):
        raise DeploymentError(
            "Weights require five objective/subjective bps values, "
            "each sum 10000, alpha+beta=10000"
        )


def check_target(
    chain_id: int, local: bool, signer: Any, roles: dict, test_addresses: set[str]
) -> None:
    expected = LOCAL if local else SEPOLIA
    if chain_id != expected:
        raise DeploymentError(f"Wrong RPC chain ID {chain_id}; expected {expected}")
    from ape_accounts.accounts import KeyfileAccount

    if not local:
        if not isinstance(signer, KeyfileAccount):
            raise DeploymentError("Sepolia requires an encrypted Ape keyfile alias")
        configured = {
            signer.address, roles["manager"], roles["buffer"],
            *roles["certifiers"], *roles["entities"],
        }
        if {v.lower() for v in configured} & {v.lower() for v in test_addresses}:
            raise DeploymentError("Known development test accounts are forbidden on Sepolia")
    if signer.address in [roles["buffer"], *roles["certifiers"], *roles["entities"]]:
        raise DeploymentError("Deployer may only overlap the manager role")


def ensure_unused(manifest: Path, journal: Path) -> None:
    if manifest.exists() or journal.exists():
        raise DeploymentError(
            "Deployment or recovery journal already exists; "
            "inspect it before any new deployment"
        )


def write_exclusive(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(data, stream, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())


class Journal:
    """Claim the run before sending; atomically checkpoint each intent and receipt."""

    def __init__(self, path: Path, data: dict):
        self.path, self.data = path, data
        write_exclusive(path, data)

    def save(self) -> None:
        temporary = self.path.with_suffix(".tmp")
        with temporary.open("w", encoding="utf-8", newline="\n") as stream:
            json.dump(self.data, stream, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        temporary.replace(self.path)

    def send(self, name: str, function: Any, *args: Any, sender: Any, **fees: Any) -> Any:
        nonce = sender.nonce
        step = {"step": name, "nonce": nonce, "status": "pending"}
        if name.startswith("deploy:"):
            step["expectedAddress"] = to_checksum_address(
                keccak(rlp.encode([to_canonical_address(sender.address), nonce]))[-20:]
            )
        self.data["transactions"].append(step)
        self.save()
        result = function(*args, sender=sender, nonce=nonce, **fees)
        step["transactionHash"] = str(result.txn_hash)
        self.save()
        receipt = sender.provider.get_receipt(result.txn_hash) if name.startswith("deploy:") else result
        step.update(
            transactionHash=str(receipt.txn_hash),
            blockNumber=receipt.block_number,
            gasUsed=receipt.gas_used,
            status="confirmed" if int(receipt.status) == 1 else "failed",
        )
        if name.startswith("deploy:"):
            step["address"] = result.address
            self.data["contracts"][name.split(":", 1)[1]] = result.address
        self.save()
        if step["status"] != "confirmed":
            raise DeploymentError(f"Transaction failed at {name}; inspect the journal")
        return result


def verify_system(
    provider: Any, ci: Any, credit: Any, registry: Any,
    signer: Any, roles: dict, weights: Weights,
) -> None:
    checks = {
        "CI code": bool(provider.get_code(ci.address)),
        "credit code": bool(provider.get_code(credit.address)),
        "registry code": bool(provider.get_code(registry.address)),
        "CI manager": ci.manager() == signer.address,
        "CI registry": ci.registry() == registry.address,
        "registry CI": registry.ci() == ci.address,
        "registry credit": registry.credit() == credit.address,
        "minter": credit.minter() == registry.address,
        "buffer": credit.buffer() == roles["buffer"],
        "weights": list(ci.weightsOf()) == weights.as_list(),
        "weights unlocked": not ci.locked(),
        "admin": registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), signer.address),
        "manager": registry.hasRole(registry.MANAGER_ROLE(), roles["manager"]),
        "certifier rotation": list(registry.getCertifiers()) == roles["certifiers"],
        "temporary manager removed": (
            signer.address == roles["manager"]
            or not registry.hasRole(registry.MANAGER_ROLE(), signer.address)
        ),
    }
    for role, name in ((registry.CERTIFIER_ROLE(), "certifiers"), (registry.ENTITY_ROLE(), "entities")):
        checks[name] = all(registry.hasRole(role, a) for a in roles[name])
    expected_affiliations = {(p["certifier"], p["entity"]) for p in roles["affiliations"]}
    checks["affiliations"] = all(
        bool(registry.affiliated(c, e)) == ((c, e) in expected_affiliations)
        for c in roles["certifiers"] for e in roles["entities"]
    )
    failed = [name for name, ok in checks.items() if not ok]
    if failed:
        raise DeploymentError(f"Post-deployment verification failed: {', '.join(failed)}")


def deploy(
    project: Any, provider: Any, signer: Any, roles: dict, weights: Weights,
    manifest: Path, journal_path: Path, fees: dict,
) -> dict:
    ensure_unused(manifest, journal_path)
    journal = Journal(journal_path, {
        "chainId": int(provider.web3.eth.chain_id), "deployer": signer.address,
        "roles": roles, "weights": weights.as_list(), "status": "in-progress",
        "contracts": {}, "transactions": [],
        "constructors": {"CredibilityIndex": [signer.address], "CarbonCredit": [roles["buffer"]]},
        "compiler": "vyper 0.4.3",
        "versions": {name: version(name) for name in ("vyper", "snekmate", "eth-ape", "ape-vyper")},
        "sourceHashes": {
            name: hashlib.sha256(
                (project.path / "contracts" / f"{name}.vy").read_bytes()
            ).hexdigest()
            for name in ("CredibilityIndex", "CarbonCredit", "Registry")
        },
    })

    def send(name: str, fn: Any, *args: Any) -> Any:
        return journal.send(name, fn, *args, sender=signer, **fees)

    try:
        ci = send("deploy:CredibilityIndex", project.CredibilityIndex.deploy, signer.address)
        credit = send("deploy:CarbonCredit", project.CarbonCredit.deploy, roles["buffer"])
        journal.data["constructors"]["Registry"] = [ci.address, credit.address]
        registry = send("deploy:Registry", project.Registry.deploy, ci.address, credit.address)
        send("setMinter", credit.setMinter, registry.address)
        send("setRegistry", ci.setRegistry, registry.address)
        send("setWeights", ci.setWeights, weights.obj, weights.subj, weights.alpha, weights.beta)
        manager_role = registry.MANAGER_ROLE()
        send("grantManager:deployer", registry.grantRole, manager_role, signer.address)
        if signer.address != roles["manager"]:
            send("grantManager", registry.grantRole, manager_role, roles["manager"])
        for a in roles["certifiers"]:
            send(f"grantCertifier:{a}", registry.grantRole, registry.CERTIFIER_ROLE(), a)
            send(f"addCertifier:{a}", registry.addCertifier, a)
        for a in roles["entities"]:
            send(f"grantEntity:{a}", registry.grantRole, registry.ENTITY_ROLE(), a)
        for p in roles["affiliations"]:
            send("setAffiliation", registry.setAffiliation, p["certifier"], p["entity"], True)
        if signer.address != roles["manager"]:
            send("revokeTemporaryManager", registry.revokeRole, manager_role, signer.address)
        verify_system(provider, ci, credit, registry, signer, roles, weights)
        result = {
            "chainId": int(provider.web3.eth.chain_id), "registry": registry.address,
            "carbonCredit": credit.address, "credibilityIndex": ci.address,
            "deployBlock": min(t["blockNumber"] for t in journal.data["transactions"]),
        }
        write_exclusive(manifest, result)
        journal.data["status"] = "verified"
        journal.data["manifest"] = result
        journal.save()
        return result
    except BaseException as exc:
        # Provider exceptions can include credential-bearing URLs. Keep only the type.
        journal.data["status"] = "interrupted"
        journal.data["errorType"] = type(exc).__name__
        journal.save()
        raise


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--config", type=Path, required=True)
    p.add_argument("--account", default=os.environ.get("SEPOLIA_ACCOUNT_ALIAS"))
    p.add_argument("--broadcast", action="store_true", help="Allow transactions after preflight")
    p.add_argument("--local", action="store_true", help="Use test account 0 on loopback Anvil, chain 31337 only")
    p.add_argument("--rpc", default="http://127.0.0.1:8545", help="Loopback Anvil URL, only with --local")
    p.add_argument("--min-balance-wei", type=int, default=200_000_000_000_000_000)
    p.add_argument("--max-fee-gwei", type=int, default=10)
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    journal_path = None
    try:
        roles = load_roles(args.config)
        weights = load_weights()
        validate_weights(weights)
        if args.min_balance_wei <= 0 or args.max_fee_gwei <= 0:
            raise DeploymentError("Balance floor and fee cap must be positive")
        chain_id = LOCAL if args.local else SEPOLIA
        manifest = CHAIN_DIR / "deployments" / f"{chain_id}.json"
        journal_path = manifest.parent / ".runs" / f"{chain_id}.json"
        ensure_unused(manifest, journal_path)
        if args.local:
            url = urlparse(args.rpc)
            if (
                url.scheme != "http"
                or url.hostname not in {"127.0.0.1", "localhost", "::1"}
                or url.username or url.password
            ):
                raise DeploymentError("--local requires a loopback HTTP RPC URL")
            if os.environ.get("APE_FOUNDRY_HOST", args.rpc) != args.rpc:
                raise DeploymentError("Unset APE_FOUNDRY_HOST; it overrides the explicit local RPC")
            network = "ethereum:local:foundry"
            settings = {"host": args.rpc, "manage_process": False}
        else:
            if not args.account:
                raise DeploymentError("Set SEPOLIA_ACCOUNT_ALIAS or pass --account (encrypted Ape alias)")
            key = os.environ.get("ALCHEMY_API_KEY") or os.environ.get("WEB3_ALCHEMY_API_KEY")
            if not key:
                raise DeploymentError("Set ALCHEMY_API_KEY or WEB3_ALCHEMY_API_KEY")
            os.environ["WEB3_ALCHEMY_API_KEY"] = key
            network, settings = "ethereum:sepolia:alchemy", {}
        from ape import Project, accounts, networks, project as ape_project
        from ape.utils import generate_dev_accounts

        with (
            ape_project.chdir(CHAIN_DIR),
            networks.parse_network_choice(network, provider_settings=settings) as provider,
        ):
            signer = accounts.test_accounts[0] if args.local else accounts.load(args.account)
            test_addresses = {a.address for a in accounts.test_accounts}
            test_addresses.update(a.address for a in generate_dev_accounts(number_of_accounts=30))
            check_target(
                int(provider.web3.eth.chain_id), args.local, signer, roles, test_addresses
            )
            if provider.get_nonce(signer.address, "pending") != provider.get_nonce(signer.address, "latest"):
                raise DeploymentError("Deployer has pending transactions; resolve them before deploying")
            if signer.balance < args.min_balance_wei:
                raise DeploymentError(f"Insufficient balance; require at least {args.min_balance_wei} wei")
            max_fee = args.max_fee_gwei * 10**9
            priority_fee = min(provider.priority_fee, max_fee)
            if provider.base_fee + priority_fee > max_fee:
                raise DeploymentError("Current base fee plus priority fee exceeds --max-fee-gwei")
            project = Project(CHAIN_DIR)
            for name in ("CredibilityIndex", "CarbonCredit", "Registry"):
                getattr(project, name)  # Compile all required containers before any broadcast.
            print(json.dumps({"preflight": "passed", "chainId": chain_id, "deployer": signer.address,
                              "roles": roles, "weights": weights.as_list(), "maxFeePerGas": max_fee,
                              "manifest": str(manifest), "broadcast": args.broadcast}, indent=2))
            if not args.broadcast:
                print("No transactions sent. Repeat with --broadcast to deploy.")
                return 0
            result = deploy(project, provider, signer, roles, weights, manifest, journal_path,
                            {"max_fee": max_fee, "max_priority_fee": priority_fee})
            print(json.dumps(result, indent=2))
            print("Verified. Run packages/contracts/sync_abi.py to update dashboard inputs.")
        return 0
    except Exception as exc:
        # Do not echo RPC exceptions/URLs or account-unlock errors with secret material.
        message = str(exc) if isinstance(exc, (DeploymentError, FileExistsError, FileNotFoundError)) else type(exc).__name__
        print(f"Deployment stopped: {message}")
        if journal_path and journal_path.exists():
            print(f"Inspect recovery evidence: {journal_path}. Do not blindly retry.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
