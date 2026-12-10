# CATchain-Lite architecture

This document defines the system architecture, module boundaries, smart-contract interfaces, off-chain pipelines, and baseline comparison setup for CATchain-Lite. It intentionally excludes UI design, component libraries, and visual styling.

## 1. System overview

CATchain-Lite is a reduced EVM reproduction of CATchain-R (Liu et al., *npj Climate Action* 5:23, 2026) for transport-sector carbon registries. A credibility index (CI) weights each project's verified emission reduction into tradeable carbon credits and a non-transferable buffer.

The system implements five explicit improvements (I1 to I5) over the base paper:

| ID | Improvement | Owning subsystem |
| --- | --- | --- |
| I1 | Attested-input oracle boundary: 4 of 5 objective criteria derive from on-chain history; emission figures and subjective scores require a signature from the assigned certifier | `apps/chain` |
| I2 | Fixed-point basis-point arithmetic (10,000 bps = 1.0), single-slot packed weights frozen at first issuance, exact conservation (`reward + buffer = verified_t`) | `apps/analysis`, `apps/chain` |
| I3 | Deterministic round-robin certifier assignment with conflict-of-interest skip (`affiliated[c][entity]`) | `apps/chain` |
| I4 | Fair centralised baseline in PostgreSQL 16 with identical 13 operations, state-machine triggers, and a SHA-256 hash-chained audit log | `apps/baseline` |
| I5 | Reproducible NYC scenario recomputation using `max(0, E_t - G_t)` from pinned inputs, exposing the hand-edited 2048 crossing in the authors' spreadsheet | `apps/analysis` |

```mermaid
flowchart LR
    subgraph Analysis["apps/analysis (Python 3.12)"]
        A1["Step 1: Clean XLSX"]
        A2["Step 2: Pack AHP weights"]
        A3["Step 3: Simulate + Workload"]
        A1 --> A2 --> A3
    end

    subgraph Params["packages/params (generated)"]
        P1["weights.json, seeds.json"]
        P2["scenarios/*.json"]
    end

    subgraph Chain["apps/chain (Vyper 0.4.3 + Ape 0.8)"]
        C1["Registry.vy"]
        C2["CredibilityIndex.vy"]
        C3["CarbonCredit.vy"]
        C1 --> C2
        C1 --> C3
    end

    subgraph Contracts["packages/contracts (generated)"]
        K1["abi.ts, addresses.ts"]
    end

    subgraph Baseline["apps/baseline (PostgreSQL 16)"]
        B1["13 SQL functions + triggers"]
        B2["SHA-256 hash-chained audit_log"]
        B1 --> B2
    end

    subgraph Web["apps/web (Next.js 16 client boundary)"]
        W1["Role tx submission (wagmi)"]
        W2["Event-only audit reads (viem getLogs)"]
    end

    subgraph Eval["scripts/ + results/"]
        E1["Cross-app orchestration & benchmarks"]
        E2["results/*.csv & figures"]
        E1 --> E2
    end

    A2 --> P1
    A3 --> P2
    P1 --> Chain
    P2 --> Chain
    P2 --> Baseline
    P2 --> Web
    Chain --> K1
    K1 --> Web
    Chain --> W2
    W1 --> Chain
    Chain --> E1
    Baseline --> E1
    A3 --> E1
```

Key architectural decisions:

1. **No separate task runner (Turborepo, Nx, Vite+).** The repository spans Python and TypeScript. Native workspaces manage each ecosystem (`uv` workspace for Python apps, `pnpm` workspace for TypeScript), and Python scripts in `scripts/` connect cross-ecosystem steps.
2. **No backend indexer database.** Public registry totals, CI histories, and project timelines are recomputed strictly from on-chain event logs (`getLogs`) so the client never depends on a mutable server cache.
3. **No IPFS dependency.** Off-chain PDFs (PDD, validation, monitoring, verification reports) stay off-chain. Only their SHA-256 digests (`bytes32`) are stored on-chain. Any caller can re-hash a file locally to verify integrity.
4. **Three contracts instead of five.** Splitting into `Registry.vy`, `CredibilityIndex.vy`, and `CarbonCredit.vy` keeps cross-contract call gas low while staying under the 24,576-byte EIP-170 limit.

## 2. Repository and folder structure

The monorepo adapts the domain-first layout from `conduit` to a hybrid Python and TypeScript workspace.

```text
catchain-lite/
├─ apps/
│  ├─ analysis/              # Python 3.12: Steps 1-3, AHP weights, NYC simulation, T1-01, T2-01, T7
│  │  ├─ data/               # Pinned Data used for simulation.xlsx, SOURCE.txt, weights_si.csv, emissions_nyc.csv
│  │  ├─ src/catchain_analysis/
│  │  │  ├─ step1_clean.py
│  │  │  ├─ step2_weights.py
│  │  │  ├─ step3_simulate.py
│  │  │  ├─ workload.py
│  │  │  └─ sensitivity.py
│  │  ├─ tests/
│  │  └─ pyproject.toml
│  ├─ chain/                 # Vyper 0.4.3 + Ape 0.8 + snekmate: Steps 4-10, T3, T4, T1-03, T1-04, T2-02/03
│  │  ├─ contracts/
│  │  │  ├─ Registry.vy
│  │  │  ├─ CredibilityIndex.vy
│  │  │  └─ CarbonCredit.vy
│  │  ├─ deployments/        # <chainId>.json (31337.json, 11155111.json)
│  │  ├─ scripts/            # Single-app Ape scripts (deploy.py)
│  │  ├─ tests/              # pytest + Hypothesis suites
│  │  └─ pyproject.toml
│  ├─ baseline/              # PostgreSQL 16 + psycopg 3: I4 centralised registry, T1-02, T5-02
│  │  ├─ sql/                # Schema, 13 SQL functions, triggers, role grants
│  │  ├─ src/catchain_baseline/
│  │  │  ├─ db.py
│  │  │  ├─ registry.py
│  │  │  ├─ audit.py
│  │  │  └─ misuse.py
│  │  ├─ tests/
│  │  └─ pyproject.toml
│  └─ web/                   # Next.js 16 App Router client (Step 11)
│     └─ src/
│        ├─ app/             # Route entrypoints only; compose features, hold no domain logic
│        ├─ features/        # Domain-scoped modules: goals, projects, verification, credits, registry, simulation
│        ├─ services/        # Contract read/write wrappers, viem getLogs readers, query keys/options
│        ├─ components/      # Cross-feature shared modules
│        └─ lib/             # wagmi/viem config, Web Crypto SHA-256 hashing, query client
├─ packages/
│  ├─ contracts/             # @catchain/contracts (generated by scripts/sync_abi.py; do not hand-edit)
│  │  ├─ src/abi.ts          # Const-asserted ABIs for viem/wagmi type inference
│  │  └─ src/addresses.ts    # Per-chain deployed contract addresses + deploy block numbers
│  └─ params/                # @catchain/params (generated by scripts/run_analysis.py; do not hand-edit)
│     ├─ weights.json        # Packed and unpacked AHP weights + alpha/beta in bps
│     ├─ seeds.json          # Fixed RNG seeds (355, 0..9, 1000..1999)
│     └─ scenarios/          # bau.json, us_aligned.json, goals.json, workload_N*.json, misuse_cases.json
├─ scripts/                  # Cross-app Python scripts run via `uv run scripts/<name>.py`
│  ├─ doctor.py              # Verifies tool versions (Python, uv, Node, pnpm, Git, Anvil, Docker, Ape, Vyper)
│  ├─ sync_abi.py            # Extracts ABIs and addresses from apps/chain into packages/contracts
│  ├─ run_analysis.py        # Runs Steps 1-3 and writes packages/params
│  ├─ check.py               # Compiles contracts, runs tests, syncs ABIs, builds web (CI entry)
│  ├─ e2e.py                 # T6-01 scripted end-to-end deploy, lifecycle, and event reconciliation
│  ├─ bench_gas.py           # T5-01 and T5-03 gas benchmarks into results/
│  ├─ bench_latency.py       # T5-02 Sepolia vs PostgreSQL latency benchmark into results/
│  └─ evaluate.py            # Step 12 full evaluation runner and CSV aggregator
├─ docs/
│  └─ ARCHITECTURE.md
├─ results/                  # Generated CSV outputs and report figures (never edited manually)
├─ docker-compose.yml        # PostgreSQL 16 service for apps/baseline
├─ pyproject.toml            # uv workspace root (apps/chain, apps/analysis, apps/baseline)
├─ pnpm-workspace.yaml       # pnpm workspace root (apps/web, packages/*)
└─ package.json
```

### Layer and import boundaries

Every file sits at the lowest level reachable by all its callers:

1. **Cross-app artifacts flow one way through `packages/`.** `apps/analysis` writes `packages/params`. `apps/chain` writes `apps/chain/deployments/<chainId>.json` and compiled artifacts; `scripts/sync_abi.py` exports them into `packages/contracts`. Consumers (`apps/web`, `apps/baseline`, `scripts/`) treat both packages as read-only inputs.
2. **Script placement.** A script used by a single app lives in that app (for example, `apps/chain/scripts/deploy.py` so `ape run deploy` finds it). Any script touching two or more apps lives in root `scripts/`.
3. **Web client layering (`apps/web/src`).** Mirrors Conduit's client boundary rules:
   - `app/` routes compose `features/` and hold no domain or chain logic.
   - `features/<domain>/` owns one domain (`goals`, `projects`, `verification`, `credits`, `registry`, `simulation`) with internal `hooks/`, `lib/`, and `context/` folders. Features do not cross-import unless an explicit dependency edge is declared; shared logic moves up to `components/` or `lib/`.
   - `services/<domain>/` owns all contract calls, `getLogs` queries, and query keys so reads and cache invalidations share one source of truth.
   - `lib/` owns chain configuration, Web Crypto SHA-256 hashing, and shared utilities.

## 3. On-chain architecture (`apps/chain`)

Target toolchain: Vyper 0.4.3, `snekmate` (`access_control`, `erc1155`), Ape 0.8 (`ape-vyper`, `ape-foundry`), Foundry Anvil. All state-mutating external functions are guarded by `@nonreentrant`.

### Contract responsibilities and state variables

| Contract | State variable | Vyper type | Owner / mutator |
| --- | --- | --- | --- |
| `Registry.vy` | `hasRole` (`snekmate` `access_control`) | `HashMap[bytes32, HashMap[address, bool]]` | Admin (`grantRole`, `revokeRole`) |
| `Registry.vy` | `certs`, `ptr` | `DynArray[address, 16]`, `uint256` | Manager (`addCertifier`); `assignCertifier` advances `ptr` |
| `Registry.vy` | `affiliated` | `HashMap[address, HashMap[address, bool]]` | Manager (`setAffiliation`) |
| `Registry.vy` | `goals` | `HashMap[address, HashMap[uint256, Goal]]` | Entity, write-once (`publishGoal`) |
| `Registry.vy` | `projects` | `HashMap[uint256, Project]` | Workflow functions, guarded by role and state |
| `Registry.vy` | `stats` | `HashMap[address, Stats]` | `submitMonitoringReport`, `verifyProject` |
| `Registry.vy` | `annual`, `certified` | `HashMap[address, HashMap[uint256, uint256 / bool]]` | `verifyProject` (certifier); `certify` (entity) |
| `CredibilityIndex.vy` | `weights_packed`, `locked` | `uint256`, `bool` | Manager (`setWeights`) until `Registry` calls `lock()` at first issuance |
| `CarbonCredit.vy` | `balanceOf`, `total_supply` (`snekmate` `erc1155`) | `HashMap` | `Registry` (`mintIssuance`, `burnForRevoke`), holders (`safeTransferFrom`, `retire`) |
| `CarbonCredit.vy` | `buffer`, `minter` | `immutable(address)` | Set once in `__init__` |
| `CarbonCredit.vy` | `retired_for`, `next_serial` | `HashMap[address, HashMap[uint256, uint256]]`, `uint256` | `retire`; `mintIssuance` |

Data structures:

- `Goal`: `target_t: uint256`, `doc_hash: bytes32`, `published_at: uint256`.
- `Project`: `entity: address`, `certifier: address`, `state: uint8`, `year: uint256`, `expected_t: uint256`, `due_date: uint256`, `pdd_hash: bytes32`, `v_hash: bytes32`, `r_hash: bytes32`, `on_time: bool`, `disclosed: uint256`, `baseline_t: uint256`, `verified_t: uint256`, `criteria_packed: uint256`, `ci_bps: uint256`.
- `Stats`: `reports: uint256`, `on_time: uint256`, `verified: uint256`, `met: uint256`.

Storage packing (I2):

- `weights_packed` packs 12 values into one `uint256` slot at 16 bits each (`sum(value_k * 2^(16*k))` for `k = 0..11`: 5 objective weights, 5 subjective weights, `alpha`, `beta`). This avoids 11 extra cold `SLOAD`s (~23,100 gas saved per issuance).
- `criteria_packed` packs the 10 criteria (5 objective + 5 subjective, each in `[0, 10_000]`) into one `uint256` slot at 16 bits each.
- Fallback for EIP-170 size risk (R4): if `Registry.vy` bytecode approaches 24,576 bytes, move objective criteria packing into `CredibilityIndex.vy`.

### Project state machine

Each project has `state: uint8`. Every workflow function checks the current state first and reverts with `'bad state'` on any invalid transition.

```mermaid
stateDiagram-v2
    [*] --> NONE : default (0)
    NONE --> REGISTERED : registerProject (ENTITY)
    REGISTERED --> ASSIGNED : assignCertifier (MANAGER)
    ASSIGNED --> VALIDATED : validate ok=True (assigned CERTIFIER)
    ASSIGNED --> REJECTED : validate ok=False (assigned CERTIFIER)
    VALIDATED --> REPORTED : submitMonitoringReport (project ENTITY)
    REPORTED --> VERIFIED : verifyProject (assigned CERTIFIER)
    VERIFIED --> ISSUED : approveIssuance (MANAGER)
    VERIFIED --> REVOKED : revoke (MANAGER)
    ISSUED --> REVOKED : revoke (MANAGER)
    REJECTED --> [*]
    REVOKED --> [*]
```

| From | Function | To | Caller and preconditions |
| --- | --- | --- | --- |
| `NONE (0)` | `registerProject` | `REGISTERED (1)` | `ENTITY` role; goal for `(sender, year)` exists; `expected_t > 0`; `due_date > block.timestamp` |
| `REGISTERED (1)` | `assignCertifier` | `ASSIGNED (2)` | `MANAGER` role; at least one certifier satisfies `c != entity` and `not affiliated[c][entity]` |
| `ASSIGNED (2)` | `validate` | `VALIDATED (3)` or `REJECTED (4)` | Assigned certifier (`msg.sender == certifier[id]`) |
| `VALIDATED (3)` | `submitMonitoringReport` | `REPORTED (5)` | Project entity (`msg.sender == entity[id]`); `mask < 64` |
| `REPORTED (5)` | `verifyProject` | `VERIFIED (6)` | Assigned certifier; `0 < verified_t <= baseline_t`; all 5 subjective scores `<= 10_000` |
| `VERIFIED (6)` | `approveIssuance` | `ISSUED (7)` | `MANAGER` role; sets state and locks weights before external mint |
| `VERIFIED (6)` or `ISSUED (7)` | `revoke` | `REVOKED (8)` | `MANAGER` role; if `ISSUED`, burns `min(balance, reward)` from entity and shortfall from `buffer` |
| `ISSUED`, `REJECTED`, `REVOKED` | Any workflow mutation | Forbidden | Reverts `'bad state'` |

### External functions and gas estimates

| # | Contract.function | Caller | Key asserts (revert reason) | Events | Est. gas |
| --- | --- | --- | --- | --- | --- |
| 1 | `CredibilityIndex.setWeights(obj[5], subj[5], alpha, beta)` | `MANAGER` | Not locked (`'weights locked'`), sums equal 10,000 (`'bad weights'`) | `WeightsSet` | 55k |
| 2 | `Registry.addCertifier(c)` | `MANAGER` | `c` has `CERTIFIER` role (`'not certifier'`), `len(certs) < 16` | `CertifierAdded` | 52k |
| 3 | `Registry.setAffiliation(c, e, b)` | `MANAGER` | `c` has `CERTIFIER` role (`'not certifier'`) | `AffiliationSet` | 47k |
| 4 | `Registry.publishGoal(year, target_t, doc_hash)` | `ENTITY` | `target_t > 0` (`'zero target'`), `doc_hash != 0` (`'empty hash'`), `year > 1970 + block.timestamp // 31_556_952` (`'past year'`), write-once (`'goal exists'`) | `GoalPublished` | 94k |
| 5 | `Registry.registerProject(year, expected_t, due_date, pdd_hash)` | `ENTITY` | Goal exists (`'no goal'`), `expected_t > 0` (`'zero amount'`), `due_date > block.timestamp` | `ProjectRegistered` | 166k |
| 6 | `Registry.assignCertifier(id)` | `MANAGER` | State `REGISTERED`, eligible certifier exists (`'no eligible certifier'`) | `CertifierAssigned` | 72k (+4k/skip) |
| 7 | `Registry.validate(id, ok, v_hash)` | Assigned certifier | `msg.sender == certifier[id]` (`'not certifier'`), state `ASSIGNED` | `ProjectValidated` | 54k |
| 8 | `Registry.submitMonitoringReport(id, r_hash, mask)` | Project entity | `msg.sender == entity[id]` (`'not entity'`), state `VALIDATED`, `mask < 64` (`'bad mask'`) | `MonitoringReported` | 133k |
| 9 | `Registry.verifyProject(id, baseline_t, verified_t, annual_t, v_hash, scores[5])` | Assigned certifier | `msg.sender == certifier[id]`, state `REPORTED`, `0 < verified_t <= baseline_t` (`'bad amount'`), all `scores <= 10_000` (`'score > 10000'`) | `Verified` | 176k |
| 10 | `Registry.approveIssuance(id)` | `MANAGER` | State `VERIFIED`; effects precede `CarbonCredit.mintIssuance` | `CreditsIssued`, `TransferSingle` x2 | 150k |
| 11 | `CarbonCredit.safeTransferFrom(from, to, id, amt, data)` | Holder / operator | `from != buffer` (`'buffer locked'`), sufficient balance and approval | `TransferSingle` | 54k (37k overwrite) |
| 12 | `CarbonCredit.retire(id, amt, year, claim_hash)` | Holder | `amt > 0` (`'zero amount'`), `balance >= amt` (`'insufficient balance'`) | `TransferSingle`, `Retired` | 60k (43k overwrite) |
| 13 | `Registry.certify(year)` | `ENTITY` | `annual[entity][year]` set, `retired_for[entity][year] >= max(0, annual - target_t)` (`'gap not covered'`), not certified (`'already certified'`) | `Certified` | 60k |
| 14 | `Registry.revoke(id, reason)` | `MANAGER` | State `VERIFIED` or `ISSUED` | `Revoked`, `TransferSingle` | 70k |

(`addCertifier` and `setAffiliation` are grouped in Week 4 Table B3's 13 operational rows; both are external admin functions.)

### Fixed-point criteria, CI, and conservation math (I1, I2)

All scores and weights are non-negative integers in basis points (`10_000 = 1.0`). Every division uses integer floor division (`//`).

Objective criteria computed in `Registry.verifyProject`:

- `CRR = verified_t * 10_000 // baseline_t` (certifier-attested `verified_t`, `baseline_t`)
- `TIME = stats.on_time * 10_000 // stats.reports` (from `MonitoringReported` history)
- `FULF = (stats.met + (1 if verified_t >= expected_t else 0)) * 10_000 // (stats.verified + 1)` (from `ProjectRegistered` and `Verified` history)
- `COMP = 10_000 if annual_t <= goals[entity][year].target_t else 0` (certifier-attested `annual_t` vs on-chain goal)
- `TRAN = disclosed * 10_000 // 6` (from `popcount(mask)` recorded in `MonitoringReported`)

CI and issuance split computed in `CredibilityIndex.computeCI` and `Registry.approveIssuance`:

- `O = sum(w_obj[i] * C_obj[i] for i in 0..4)` (`<= 10^8`)
- `S = sum(w_subj[j] * S_subj[j] for j in 0..4)` (`<= 10^8`)
- `CI = (alpha * O + beta * S) // 10^8` (`0 <= CI <= 10_000`)
- `reward = verified_t * CI // 10_000`
- `buffer = verified_t - reward`

Hard invariants (checked by Hypothesis property and stateful tests):

1. `0 <= CI <= 10_000` and `|CI_int - CI_real| < 1 bps` for all valid inputs.
2. `reward + buffer == verified_t` (no credit created or lost to rounding).
3. `sum(balances) + sum(retired) + sum(revoked) == sum(minted)` for every token ID `id`.
4. `buffer` account transfers always revert with `'buffer locked'`.
5. Weights cannot change once `locked == True` (first issuance).

### Deterministic certifier rotation (I3)

`certs` holds up to `MAX_CERT = 16` addresses (4 in tests, with certifier 4 affiliated with entity 1). On `assignCertifier(id)`:

```python
for k in range(MAX_CERT):
    c = certs[(ptr + k) % len(certs)]
    if c != entity and not affiliated[c][entity]:
        certifier[id] = c
        ptr = (ptr + k + 1) % len(certs)
        state[id] = ASSIGNED
        break
```

If no certifier is eligible, the call reverts with `'no eligible certifier'`.

### Events and audit interface

Every off-chain consumer (DApp dashboard, T6 reconciliation script, T1-04 load counter) reconstructs state from these indexed events (`*` marks indexed topics):

- `GoalPublished(entity*, year*, target_t, doc_hash)`
- `ProjectRegistered(id*, entity*, year, expected_t, pdd_hash)`
- `CertifierAssigned(id*, certifier*)`
- `ProjectValidated(id*, ok, v_hash)`
- `MonitoringReported(id*, on_time, disclosed, r_hash)`
- `Verified(id*, certifier*, verified_t, criteria_packed, v_hash)`
- `CreditsIssued(id*, entity*, ci_bps, reward, buffer, serial_start)`
- `TransferSingle(operator*, from*, to*, id, value)`
- `Retired(account*, id*, amount, year, claim_hash)`
- `Certified(entity*, year*, gap, retired)`
- `Revoked(id*, burned, from_buffer, reason)`

`apps/web` queries logs from the contract deploy block recorded in `packages/contracts/src/addresses.ts` in 10,000-block pages (reducing window size on RPC limit errors) and polls every 12 s on Sepolia.

### Security boundaries and documented limitations

The on-chain design guarantees immutability of goals, role enforcement, state-machine ordering, conflict-free assignment, and credit conservation. It explicitly does not block three edge threats, which are tested and documented as limitations:

- **T4-08 (Leaked certifier key):** Valid signature from the assigned certifier succeeds. Damage is bounded by `verified_t <= baseline_t`, the non-transferable buffer, public signer attribution in `Verified`, and manager `revoke()`.
- **T4-09 (Undeclared entity-certifier collusion):** Undetectable on-chain; requires off-chain document audit and subsequent `revoke()`.
- **T4-10 (Deleted off-chain document):** On-chain `bytes32` hash detects missing or altered files, but cannot recover deleted off-chain PDFs.

## 4. Off-chain analysis and workload pipeline (`apps/analysis`)

Only two external inputs enter the repository:

1. `Data used for simulation.xlsx` from `AdamXinlaiLiu/CATchain` at commit `5bc457c`, pinned by SHA-256 `dc5d26662e8df8e0bb4bec615620ac689b8cc3b062de08ad910f9fb139284bc2` in `apps/analysis/data/SOURCE.txt`.
2. Published AHP weights from Supplementary Table 2 of Liu et al. (2026) in `apps/analysis/data/weights_si.csv`.

Pipeline steps:

- **Step 1 (`step1_clean.py`).** Verifies the pinned SHA-256 of the workbook, melts the BAU and U.S.-aligned sheets (46 years, 2005 to 2050, 7 series) into `data/emissions_nyc.csv` (322 rows: `year, series, value_t, observed`), asserts `E[2005] = 16,210,000` and `E[2023] = 12,590,000`, and logs spreadsheet anomalies to `data_issues.md`.
- **Step 2 (`step2_weights.py`).** Converts the 10 weights to basis points:
  - Objective: CRR `3910`, timeliness `1640`, fulfillment `2140`, completeness `1270`, transparency `1040` (sum `10000`).
  - Subjective: innovation `2450`, alignment `1370`, community `1340`, consistency `1590`, long-term `3250` (sum `10000`).
  - Defaults: `alpha = 5000`, `beta = 5000`.
  - Asserts exact 10,000 sums (stops rather than renormalising silently), packs all 12 values into `packed`, checks AHP consistency ratio `CR < 0.10` for T2-01 sensitivity matrices, and writes `packages/params/weights.json`.
- **Step 3 (`step3_simulate.py`, `workload.py`).**
  - Goal path (Suppl. Eq. 2): `G_t = E_0 * (1 - 0.0123)^(t - 2005)` for `t <= 2020`; `0.83 * E_0 * (1 - 0.0494)^(t - 2020)` for `t <= 2030`; `0.5 * E_0 * (1 - 0.0448)^(t - 2030)` after.
  - BAU: `r = round(mean((E_{t-1} - E_t) / E_{t-1}, 2006..2023), 4) = 0.0113`, projected from 2024.
  - U.S.-aligned: from observed `E_2023 = 12,590,000`, `-4.94%/yr` through 2030 and `-4.48%/yr` through 2050; tokens `T_t = max(0, E_t - G_t)` (2050 gap `290,288 t`, no 2048 crossing).
  - Workload generator (`default_rng(355)`): generates 1 manager, 4 certifiers (certifier 4 affiliated with entity 1), 5 entities, 1 buffer, workloads `N in {10, 100, 1000}` (`expected_t ~ U[500, 5000]`, `baseline_t = expected_t * U[1.0, 1.3]`, `verified_t = baseline_t * (1 - p - l)`, `on_time ~ Bern(0.8)`, `disclosures ~ Bin(6, 0.9)`, `scores ~ U[5000, 10000]`, `annual_t = goal * U[0.9, 1.2]`), and 14 hand-written misuse cases.
  - Writes `packages/params/scenarios/{bau,us_aligned,goals,workload_N10,workload_N100,workload_N1000,misuse_cases}.json` and `packages/params/seeds.json`.

## 5. Centralised baseline architecture (`apps/baseline`)

The centralised baseline (I4) implements the same registry specification in PostgreSQL 16 (run via `docker-compose.yml`, driven by `psycopg 3`) so T1-02 and T5-02 compare equivalent systems on identical inputs:

- **Schema and logic.** Tables mirror `goals`, `projects`, `stats`, `certifiers`, `affiliations`, `balances`, `retirements`, `certifications`, and `weights`. All 13 operations are implemented as SQL functions with identical role checks, thresholds, and integer CI rounding. Triggers enforce the state machine.
- **Hash-chained audit log.** An append-only `audit_log` table records `(seq, ts, actor, action, payload, prev_hash, row_hash)` where `row_hash = SHA-256(prev_hash || row)`. A standalone verifier (`audit.py`) walks the chain from genesis.
- **Principals.** `app_user` holds only `EXECUTE` grants on the 13 SQL functions and `SELECT` on views; it cannot alter tables directly. A separate `superuser` role represents a compromised database administrator for misuse cases A1 (modify a published goal) and A2 (modify a row and recompute the entire `audit_log` hash chain).

## 6. Execution environments and orchestration

### Networks and key management

| Network | Chain ID | Role | Accounts and keys |
| --- | --- | --- | --- |
| Anvil (local) | `31337` | Automine; T1 to T4, T5-01, T5-03, T6-01 | Anvil default test accounts |
| Sepolia | `11155111` | T5-02 latency, T6-02 DApp end-to-end, Etherscan verification | One test account per role in Ape encrypted keystore; no private key in repo; Alchemy free RPC with public RPC fallback |

Python transaction scripts enforce a uniform delivery policy: wait up to 120 s for a receipt, replace a stuck pending transaction with the same nonce and a 20% higher fee, log reverts without retrying, and read on-chain state before resending to keep operations idempotent.

### Cross-app pipeline (`scripts/`)

1. `uv run scripts/doctor.py`: checks Python 3.12, uv, Node 20.9+, pnpm, Git, Anvil, Docker, Ape 0.8+, Vyper 0.4+.
2. `uv run scripts/run_analysis.py`: runs Steps 1 to 3 and populates `packages/params/`.
3. `uv run --package catchain-chain ape run deploy --network <net>`: deploys the 3 contracts, configures roles, certifiers, affiliation, and packed weights, verifies read-backs and EIP-170 size, and writes `apps/chain/deployments/<chainId>.json`.
4. `uv run scripts/sync_abi.py`: generates `packages/contracts/src/abi.ts` and `packages/contracts/src/addresses.ts`.
5. `uv run scripts/check.py`: compiles contracts, runs unit/property tests, syncs ABIs, and builds `apps/web` (CI entry point).
6. `uv run scripts/evaluate.py --net <local|sepolia>`: executes T1 to T7 scenarios with registered run counts and seeds, writing raw CSVs to `results/`.

## 7. Verification and evaluation matrix

| Hypothesis | Linked scenarios | Acceptance bar |
| --- | --- | --- |
| H1 (I1, I4) | T1-02 (14x2), T4-01..12 (+200 fuzz/stateful), T2-02 (ablation) | Contracts block >= 9/12 misuse cases and prevent A1/A2; PostgreSQL misses >= 2 cases contracts block |
| H2 (I3) | T1-04 (1,000 assignments x 3 seeds) | 0 conflicts of interest; non-affiliated certifier count spread <= 2 |
| H3 (I5) | T1-01, T7-01 (1,000 Monte Carlo) | BAU relative error < 0.5% in every year; recomputed U.S.-aligned 2050 gap > 0 (~290,288 t), <= 5% Monte Carlo draws cross |
| H4 (I5) | T2-01 (46 settings x 3 profiles) | Changing any single AHP weight by +-20% moves CI by <= 100 bps on all 3 profiles |
| H5 (I2) | T5-01 (520 tx), T5-03 (30 lifecycles), T2-03 (packing ablation) | Gas within +-25% of Table B3 estimates; lifecycle <= 900k gas; N=10 vs N=1000 < 1% diff; packed weights save >= 20k gas/issuance |
| H6 (I4) | T5-02 (120 Sepolia tx across 2 windows; 1,000 DB commits) | Sepolia 1-conf median <= 24 s (expected 7 to 15 s, p95 24 to 36 s); PostgreSQL commit median <= 20 ms |
| H7 (I2) | T1-03 (10,000 `eth_call` inputs) | Max `|CI_int - CI_real| < 1 bps`, `0 <= CI <= 10_000`, `reward + buffer == base` with 0 violations |
| End-to-end | T3-01..32 (functional), T6-01 (3 Anvil runs), T6-02 (3 Sepolia DApp runs), T7-02 (gaming) | All 32 T3 pass; T6 dashboard totals equal Python `getLogs` sums exactly; static analysis via Slither (fallback Mythril + manual SWC checklist) |

Milestones: **M1** implementation and T3 green on Anvil (13/12/2026); **M2** configuration freeze at `git tag v0.9` (16/12/2026); **M3** T1 to T7 completed with raw CSVs in `results/` (20/12/2026); **M4** final analysis and report (24/12/2026).
