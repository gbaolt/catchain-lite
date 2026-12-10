# CATchain-Lite roadmap

Live todo list and milestone tracker for CATchain-Lite. Update checkboxes as each item completes. Architectural contracts live in [ARCHITECTURE.md](./ARCHITECTURE.md); UI tokens and Paper-first rules live in [DESIGN.md](./DESIGN.md).

## Milestones

| Milestone | Exit criteria | Target date | Status |
| --- | --- | --- | --- |
| M0: Repo & design setup | Monorepo scaffold, `ARCHITECTURE.md`, `DESIGN.md`, `ROADMAP.md`, `apps/web` initialized with preset `b1ZhgOWyw` | 10/12/2026 | In progress |
| M1: Implementation done | Steps 1 to 3, 3 Vyper contracts, and all 32 T3 functional tests pass on Anvil | 13/12/2026 | Not started |
| M2: Configuration frozen | Code, weights, seeds, and thresholds committed and tagged `v0.9`; T3 and T4 green | 16/12/2026 | Not started |
| M3: Tests completed | T1 to T7 executed with registered run counts; raw CSVs and logs saved in `results/` | 20/12/2026 | Not started |
| M4: Analysis written | Results compared with Week 4 Table 11 expected values; final report, slides, and demo video ready | 24/12/2026 | Not started |

## Phase 0: Repository, docs, and web base

- [x] Scaffold `catchain-lite` hybrid `uv` + `pnpm` monorepo
- [x] Write `docs/ARCHITECTURE.md` (system design, contracts, pipelines, Conduit-aligned folder structure)
- [x] Write `docs/DESIGN.md` (shadcn preset `b1ZhgOWyw`, Paper-first workflow, domain UI rules)
- [x] Write `docs/ROADMAP.md`
- [x] Scaffold `apps/web` with Next.js 16 App Router, Conduit `src/` layout, and shadcn preset `b1ZhgOWyw`
- [ ] Run `uv run python scripts/doctor.py` and confirm all toolchain versions on dev machines

## Phase 1: Off-chain data, weights, and simulation (`apps/analysis`, Steps 1 to 3)

- [ ] Add `Data used for simulation.xlsx` (commit `5bc457c`, SHA-256 pinned in `data/SOURCE.txt`) and `data/weights_si.csv`
- [ ] Implement `step1_clean.py` -> `data/emissions_nyc.csv` (322 rows) and `data_issues.md`
- [ ] Implement `step2_weights.py` -> `packages/params/weights.json` (10,000 bps sums, packed hex, CR < 0.10 check)
- [ ] Implement `step3_simulate.py` and `workload.py` -> `packages/params/scenarios/{bau,us_aligned,goals,workload_N10,workload_N100,workload_N1000,misuse_cases}.json` and `packages/params/seeds.json`
- [ ] Add `scripts/run_analysis.py` and verify T1-01 (BAU error < 0.5%, U.S.-aligned 2050 gap ~290,288 t, deterministic SHA-256)

## Phase 2: Smart contracts and functional tests (`apps/chain`, Steps 4 to 10, M1)

- [ ] Verify Vyper 0.4.3, `snekmate`, Ape 0.8 (`ape-vyper`, `ape-foundry`), and Anvil on Windows (or WSL2 fallback per Risk R2)
- [ ] Implement `CredibilityIndex.vy` (`weights_packed`, `setWeights`, `lock`, `computeCI`, `weightsOf`)
- [ ] Implement `CarbonCredit.vy` (`snekmate` ERC-1155, immutable `buffer` and `minter`, `safeTransferFrom` buffer lock, `retire`, `mintIssuance`, `burnForRevoke`)
- [ ] Implement `Registry.vy` (`snekmate` `access_control`, `addCertifier`, `setAffiliation`, `publishGoal`, `registerProject`, `assignCertifier`, `validate`, `submitMonitoringReport`, `verifyProject`, `approveIssuance`, `certify`, `revoke`)
- [ ] Write `apps/chain/scripts/deploy.py` with read-back checks, EIP-170 bytecode size check (< 24,576 bytes), and `apps/chain/deployments/<chainId>.json` output
- [ ] Write `scripts/sync_abi.py` -> `packages/contracts/src/{abi.ts,addresses.ts}`
- [ ] Write and pass all 32 T3 functional tests (`T3-01` to `T3-32`) on Anvil

## Phase 3: Centralised baseline (`apps/baseline`, I4)

- [ ] Start PostgreSQL 16 via `docker-compose.yml`
- [ ] Implement SQL schema, 13 SQL functions matching contract rules, state-machine triggers, and `audit_log` (`SHA-256(prev_hash || row)`)
- [ ] Configure `app_user` (function execute grants only) and `superuser` roles
- [ ] Implement `audit.py` hash-chain verifier and `misuse.py` 14-case driver (T4-01..12 + A1, A2)

## Phase 4: Security, sensitivity, robustness, and freeze (M2)

- [ ] Implement and pass `T4-01` to `T4-12` misuse tests + Hypothesis property and stateful invariant tests (200 runs, seed 355)
- [ ] Run static analysis (Slither on Vyper 0.4.3; fallback Mythril on bytecode + manual SWC checklist per Risk R5)
- [ ] Run `T2-01` CI sensitivity (46 settings x 3 profiles), `T7-01` reproduction robustness (1,000 Monte Carlo), `T7-02` gaming (1,000 draws), and `T1-04` round-robin vs random (1,000 x 3 seeds)
- [ ] Add `scripts/check.py` CI gate (compile, test, sync ABIs, build web)
- [ ] Freeze configuration and tag `v0.9` (M2)

## Phase 5: Web DApp and public dashboard (`apps/web`, Step 11)

- [ ] Connect Paper MCP and sync `b1ZhgOWyw` tokens into a `CATchain-Lite` Paper file
- [ ] Design app shell and public audit dashboard in Paper (1440px desktop, 390px mobile)
- [ ] Wire `wagmi` 2, `viem` 2, RainbowKit 2, `@catchain/contracts`, and `@catchain/params` in `apps/web/src/lib/` and `services/`
- [ ] Build Public pages: event-only registry totals (`getLogs`), CI history, project timeline, Web Crypto SHA-256 document checker, NYC simulation charts (`uisdk`)
- [ ] Design in Paper and build Entity pages: publish goal, register project, submit monitoring report, retire credits, certify annual gap
- [ ] Design in Paper and build Certifier pages: assigned queue, validate project, verify project (attested inputs + 5 scores)
- [ ] Design in Paper and build Manager pages: assign certifier, approve issuance, revoke project, set weights and affiliations

## Phase 6: Benchmarks, end-to-end runs, and delivery (M3, M4)

- [ ] Run `T1-02` (14 misuse cases x 2 systems), `T1-03` (10,000 `eth_call` inputs), `T2-02` (I1 ablation), and `T2-03` (packing ablation)
- [ ] Run `T5-01` (520 tx across `N in {1, 10, 100, 1000}`) and `T5-03` (30 lifecycles) via `scripts/bench_gas.py`
- [ ] Fund Sepolia role accounts (target >= 0.18 SepoliaETH) and deploy + verify contracts on Etherscan
- [ ] Run `T5-02` latency benchmark (120 Sepolia tx across 2 time windows vs 1,000 PostgreSQL commits) via `scripts/bench_latency.py`
- [ ] Run `T6-01` (3 fresh Anvil scripted E2E runs via `scripts/e2e.py`) and `T6-02` (3 fresh Sepolia DApp runs)
- [ ] Save all raw CSVs and report figures to `results/` via `scripts/evaluate.py` (M3)
- [ ] Compare all results against Week 4 Table 11 expected values and complete final report, slides, and demo video (M4)
