# Sepolia deployment

This deploys Registry, CarbonCredit and CredibilityIndex without changing their contract semantics. The default command performs preflight only. Public-chain transactions require `--broadcast`, an encrypted Ape alias and RPC chain ID `11155111`. Local rehearsal accepts only a loopback Anvil endpoint with chain ID `31337`.

## PowerShell setup

Run these commands from the repository root. Install Foundry/Anvil for the local rehearsal and Python 3.12 plus `uv` for Ape/Vyper.

```powershell
uv sync --all-packages --frozen
if (-not (Test-Path apps/chain/sepolia.json)) {
    Copy-Item apps/chain/sepolia.example.json apps/chain/sepolia.json
}
uv run --package catchain-chain ape accounts import sepolia-deployer
```

The account import command prompts locally for the key and a strong encryption password. Use a dedicated Sepolia account. Never enter a key as a CLI argument, save it in `.env`, or use a development mnemonic. Ape stores the encrypted keyfile outside this repository. Other role holders can import their own aliases separately; deployment only needs the deployer's signer.

Edit `apps/chain/sepolia.json` with real addresses. Its zero-address placeholders deliberately fail validation. All role addresses must be nonzero and distinct. Use 1 to 16 certifiers, at least one entity, and list any affiliations explicitly as `{"certifier":"0x...","entity":"0x..."}`. The certifier list fixes initial round-robin order. A certifier affiliated with an entity is skipped for that entity. Each entity needs at least one unaffiliated certifier. Use checksummed addresses to catch typing errors. The CLI rejects invalid mixed-case checksums and accepts lowercase addresses.

The deployer may also be `manager`. Otherwise the script grants the deployer a temporary manager role for initialization and revokes it before publishing. The deployer retains Registry's default admin role and is the immutable CredibilityIndex weights manager. Keep that encrypted alias available for future weight administration. The buffer is immutable and cannot transfer or retire its credits. Manager, certifier and entity addresses are public configuration, not keys.

Set these variables in the current PowerShell session. The Python entry point does not load `.env` automatically. Do not paste real values into commands shared in reports or chat.

```powershell
$env:ALCHEMY_API_KEY = '<dedicated Sepolia RPC API key>'
$env:SEPOLIA_ACCOUNT_ALIAS = 'sepolia-deployer'
```

`WEB3_ALCHEMY_API_KEY` is also accepted. The script maps `ALCHEMY_API_KEY` to Ape Alchemy's supported variable and selects `ethereum:sepolia:alchemy`. No RPC URL or key is written to the deployment files. Fund the deployer with SepoliaETH before preflight. Role holders only need ETH when they later submit their own transactions.

## Preflight and broadcast

```powershell
uv run --package catchain-chain python -m catchain_chain.deploy --config apps/chain/sepolia.json
# Review chain ID, deployer, role addresses, weights, fee cap and destination.
uv run --package catchain-chain python -m catchain_chain.deploy --config apps/chain/sepolia.json --broadcast
```

Preflight validates role addresses and affiliation membership, rejects the configured Ape development accounts, validates the repository's AHP weights, compiles the three contracts, checks the actual RPC chain ID, checks pending nonces and verifies the deployer's balance and current EIP-1559 fees. It does not unlock the signer or submit transactions. The default balance floor is `200000000000000000` wei (0.2 SepoliaETH); the per-transaction fee cap is 10 gwei. Adjust deliberately with `--min-balance-wei` and `--max-fee-gwei`. The balance floor is an operator-selected reserve, not a gas estimate or a guarantee that the entire run can finish. Preflight is not an EVM simulation of every future transaction.

Broadcast prompts through Ape to unlock and approve transactions. No automatic signing is enabled. Use one deployment process and do not send unrelated transactions from the deployer during the run. Each accepted transaction consumes gas even if a later step fails. Weights come from `packages/params/weights.json` when present, otherwise the existing constants in `system.py`. The exact 12 bps values are recorded in the journal.

The script deploys all three contracts, sets the one-time minter and registry links, sets weights, grants roles, adds certifiers in order and sets affiliations. Readback verifies deployed code, both directions of the links, immutable manager/buffer, admin and operational roles, removal of the temporary manager, exact weights, unlocked state, certifier order and every configured certifier/entity affiliation. It publishes only after these checks pass.

The resulting `apps/chain/deployments/11155111.json` has the dashboard's existing shape:

```json
{
  "chainId": 11155111,
  "registry": "0x...",
  "carbonCredit": "0x...",
  "credibilityIndex": "0x...",
  "deployBlock": 1234567
}
```

`deployBlock` is the earliest confirmed deployment block across the three contracts, so event scans include every initialization transaction. Neither an existing manifest nor a prior `.runs/11155111.json` journal can be overwritten. The script does not seed projects, issue credits or lock weights.

## Recovery after a partial failure

Back up `apps/chain/deployments/.runs/11155111.json` after deployment. This ignored file contains public addresses, roles, weights, source hashes, constructor arguments, per-step sender nonce and, when available, transaction hash, block number and gas used. It records a pending intent before each send and checkpoints receipts after confirmation. Contract creation intents include the expected contract address derived from deployer and nonce.

If the process stops, **do not delete the journal and rerun**. Inspect the last step on Sepolia Etherscan with the deployer address and nonce. A timeout or interrupted prompt can leave a transaction pending or already mined even when the journal has no hash. Query the receipt, transaction status and expected deployment address before deciding what happened. A process kill can leave status `in-progress`; treat it as an uncertain partial run. Keep any `.tmp` checkpoint alongside the journal if storage failed.

There is no automatic resume or rollback. Keep the same source revision and encrypted alias. For a recoverable run, attach the journal addresses through Ape's `Project(...).<Contract>.at(address)`, inspect on-chain state, and approve only the missing initialization calls. `CarbonCredit.setMinter` and `CredibilityIndex.setRegistry` are one-time setters and must never be replayed blindly. After resolving all pending transactions and completing initialization, use `catchain_chain.deploy.verify_system` with the journal's exact roles/weights and deployer. Publish a manifest only after this readback succeeds, then run the sync command below. For a fresh replacement instead, archive the old manifest and entire journal outside the deployment directory first, record why the run was abandoned and account for spent gas. The script never replaces an existing deployment automatically.

If manifest writing fails, the journal still has the successful receipts. If the manifest exists but the journal's final checkpoint failed, validate both against the chain before using the manifest. The journal cannot guarantee a transaction hash if RPC submission succeeds but the response is lost; the persisted deployer/nonce and expected address support that investigation.

## Etherscan source verification

Source verification is a separate explicit network operation. Run it yourself after deployment with the same checkout, Vyper 0.4.3, installed snekmate version, constructor arguments and Ape build cache used for deployment. The journal records source SHA-256 hashes and constructor arguments. Do not clean `.build/` until verification and recovery are complete.

```powershell
$env:ETHERSCAN_API_KEY = '<Etherscan API key>'
$env:WEB3_ALCHEMY_API_KEY = $env:ALCHEMY_API_KEY
Push-Location apps/chain
uv run --package catchain-chain --extra explorer ape console --network ethereum:sepolia:alchemy
# Exit the Ape console after the Python commands below.
Pop-Location
```

Run this Python in the Ape console. `publish_contract` submits source to the explorer, not a blockchain transaction. These calls use the same local contract types and deployment hashes from the journal.

```python
import json
from pathlib import Path
run = json.loads(Path("deployments/.runs/11155111.json").read_text())
explorer = chain.provider.network.explorer
for name in ("CredibilityIndex", "CarbonCredit", "Registry"):
    tx = next(t for t in run["transactions"] if t["step"] == f"deploy:{name}")
    contract = getattr(project, name).at(run["contracts"][name], txn_hash=tx["transactionHash"])
    explorer.publish_contract(contract.address)
```

The optional `explorer` extra supplies the locked `ape-etherscan` plugin and respects the workspace's Windows dependency override. Ape Etherscan 0.8.8 exposes the explorer API above, rather than an `ape etherscan verify` command. If Etherscan rejects verification, inspect its error and use its Vyper verification form with the recorded constructor arguments and the exact compiler inputs. Verify all three addresses on `https://sepolia.etherscan.io`. The deployment script does not claim source verification has succeeded.

## Dashboard

```powershell
uv run --package catchain-chain python packages/contracts/sync_abi.py
# Put the following in apps/web/.env.local. Next.js reads it on startup/build.
# NEXT_PUBLIC_RPC_URL_11155111=https://eth-sepolia.g.alchemy.com/v2/<browser RPC key>
pnpm --filter web dev
```

The sync command compiles the pinned ABIs and copies manifests into `packages/contracts/src/deployments.ts`; it never treats the nested `.runs` journal as a deployment. Review the real manifest and generated diff together before publishing dashboard configuration. Restart or rebuild Next.js after changing an RPC value or generated manifest. Select Sepolia in the dashboard. It reads without a wallet. `NEXT_PUBLIC_*` values are visible to browser users; use a separate RPC key with provider restrictions appropriate to the dashboard. Missing manifest or RPC settings leave the existing unavailable state. Never paste a private RPC secret into a public environment value.

## Local rehearsal and checks

In a second PowerShell terminal, start `anvil --chain-id 31337`. Make a separate role JSON using the development addresses Anvil prints. Local mode uses Anvil's default test account 0 as deployer; use distinct accounts for the other roles, and ensure the buffer is not account 0. These addresses are forbidden in Sepolia mode.

```powershell
uv run --package catchain-chain python -m catchain_chain.deploy --local --config apps/chain/local.json
uv run --package catchain-chain python -m catchain_chain.deploy --local --config apps/chain/local.json --broadcast
uv run --package catchain-chain python packages/contracts/sync_abi.py
Push-Location apps/chain
uv run --package catchain-chain pytest tests/test_deploy.py -q
uv run --package catchain-chain pytest tests -q
Pop-Location
```

Local mode writes `31337.json` and `.runs/31337.json` with the same protection rules. Its optional `--rpc` accepts a loopback HTTP URL only. Keep any existing local deployment before rehearsing. Automated tests use temporary project/output directories, deploy the real contracts to Anvil, exercise preflight and failure paths, sync the resulting manifest, and pass that generated data through the dashboard's actual deployment parser. They require installed web dependencies and Node.js as well as Anvil. Tests do not retain generated dashboard artifacts or contact Sepolia.
