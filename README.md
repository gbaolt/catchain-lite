# CATchain-Lite

A reduced reproduction of CATchain-R (Liu et al., *npj Climate Action* 5:23, 2026) on Ethereum. A carbon registry for the transport sector where a credibility index (CI) decides how many credits a reduction project receives.

IS355 final project, group All Hail Qin Shi Huang.

## Layout

```
apps/
  web/        Next.js 16 DApp (carbon entity, certifier, manager, public dashboard)
  chain/      Ape + Vyper: contracts/ tests/ scripts/ deployments/
  analysis/   AHP weights, NYC system-dynamics reproduction, CI sensitivity
  baseline/   PostgreSQL baseline with a hash-chained audit log
packages/
  contracts/  abi.ts, addresses.ts (generated from apps/chain, do not edit)
  params/     weights.json, scenarios/*.json (generated from apps/analysis)
scripts/      doctor.py and the cross-app scripts
results/      CSV results and figures
```

## Setup

Requires Python 3.12 with uv, Node 20.9+ with pnpm, Foundry (`anvil`), Docker and Git.

```sh
uv sync
uv run python scripts/doctor.py
```

`doctor.py` prints each tool's version and exits non-zero while anything is missing.

Copy `.env.example` to `.env` for Sepolia and database settings. Never commit `.env` or any private key.

## Data sources

- `Data used for simulation.xlsx` from the authors' repository, https://github.com/AdamXinlaiLiu/CATchain at commit `5bc457c`.
- AHP weights from Supplementary Table 2 of the paper.
