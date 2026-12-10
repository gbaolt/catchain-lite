# CATchain-Lite roadmap

Live todo list and milestone tracker for CATchain-Lite. Update checkboxes as each item completes. Architectural contracts live in [ARCHITECTURE.md](./ARCHITECTURE.md); UI tokens and Paper-first rules live in [DESIGN.md](./DESIGN.md).

## Team roles and backup owners (Risk R6)

| Member(s) | Role | Primary scope | Backup owner |
| --- | --- | --- | --- |
| `Bảo` | Member 2 (Developer) | `apps/chain`, `apps/web` (Paper-first), CI, `T5` benchmarks, `scripts/e2e.py`, Sepolia deploys | `Minh+Dũng` (chain/E2E) |
| `Đăng` | Member 3 (Data & Simulation) | `apps/analysis` (Steps 1 to 3), `packages/params`, `T1-01`, `T2-01`, `T7-01`, `T7-02`, `T1-04` | `Minh+Dũng` (Python analysis) |
| `Minh+Dũng` | Members 1 + 4 (Testing, Baseline, Report) | `apps/baseline` (PostgreSQL 16 + audit log), `T3`, `T4`, static analysis, `T1-02`, `T1-03`, `T2-02`, `T2-03`, `T6` checklist, lecturer follow-ups, report, slides, demo | `Bảo` (contract/DApp fixes) |

## Milestones

| Milestone | Exit criteria | Target date | Status |
| --- | --- | --- | --- |
| M0: Repo & design setup | Monorepo scaffold, `ARCHITECTURE.md`, `DESIGN.md`, `ROADMAP.md`, `apps/web` initialized with preset `b1ZhgOWyw`, `Bảo` machine `doctor.py` green | 10/12/2026 | Done |
| M1: Implementation done | Steps 1 to 3, 3 Vyper contracts, PostgreSQL baseline, and all 32 `T3` functional tests pass on Anvil | 13/12/2026 | Not started |
| M2: Configuration frozen | Code (including ablated builds), weights, seeds, and thresholds committed and tagged `v0.9`; `T3` and `T4` green | 16/12/2026 | Not started |
| M3: Tests completed | Final `T1` to `T7` executed on frozen `v0.9` with registered run counts; raw CSVs and logs saved in `results/` | 20/12/2026 | Not started |
| M4: Analysis written | Results compared with Week 4 Table 11 expected values; final report, slides, and demo video ready | 24/12/2026 | Not started |

## Immediate and ongoing (starting 10/12)

- [ ] `[All]` Claim SepoliaETH daily across 4 test accounts (target >= 0.18 ETH at 3 gwei, buffer to 0.59 ETH at 10 gwei; fallback per Risk R1: cut `T5-02` to 20 tx/fn)
- [ ] `[Minh+Dũng]` Confirm lecturer open questions (Week 3 feedback response, Week 7 defense slot, local vs Sepolia DApp demo requirement, `T1-02` scope)

## Phase 0: Repository, tooling, and CI (10/12)

- [x] `[Bảo]` Scaffold `catchain-lite` hybrid `uv` + `pnpm` monorepo
- [x] `[Bảo]` Write `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, and `docs/ROADMAP.md`
- [x] `[Bảo]` Scaffold `apps/web` with Next.js 16 App Router, Conduit `src/` layout, and shadcn preset `b1ZhgOWyw`
- [x] `[Bảo]` Confirm `uv run python scripts/doctor.py` passes on `Bảo`'s machine
- [ ] `[Đăng]` Confirm `uv run python scripts/doctor.py` passes on `Đăng`'s machine
- [ ] `[Minh+Dũng]` Confirm `uv run python scripts/doctor.py` passes on `Minh`'s and `Dũng`'s machines (including Docker + Ape/Anvil)
- [ ] `[Bảo]` Populate remaining Python dependencies (`snekmate`, `pytest`, `hypothesis`, `ape-alchemy` in `apps/chain`; `openpyxl`, `pandas`, `numpy`, `matplotlib` in `apps/analysis`; `psycopg` in `apps/baseline`)
- [ ] `[Bảo]` Smoke-test `wagmi` 2, `viem` 2, RainbowKit 2, `nuqs`, and `uisdk` install against React `19.3.1` in `apps/web`
- [ ] `[Bảo]` Add `scripts/check.py` and `.github/workflows/ci.yml` (compile, pytest, ABI sync, web build on push)

## Week 5 parallel tracks (10 to 13/12, target M1)

Tracks 1A, 1B, and 1C run in parallel. `Bảo` starts Track 1B immediately using the fixed Step 2 weight constants in `docs/ARCHITECTURE.md` without waiting for Track 1A.

### Track 1A: Off-chain data, weights, and simulation (`apps/analysis`, Steps 1 to 3)

- [ ] `[Đăng]` Add pinned `Data used for simulation.xlsx` (commit `5bc457c`, SHA-256 in `data/SOURCE.txt`) and `data/weights_si.csv` (due 10/12)
- [ ] `[Đăng]` Implement `step1_clean.py` -> `data/emissions_nyc.csv` (322 rows) and `data_issues.md` (due 11/12)
- [ ] `[Đăng]` Implement `step2_weights.py` -> `packages/params/weights.json` (10,000 bps sums, packed hex, CR < 0.10 check) (due 11/12)
- [ ] `[Đăng]` Implement `step3_simulate.py` and `workload.py` -> `packages/params/scenarios/{bau,us_aligned,goals,workload_N10,workload_N100,workload_N1000,misuse_cases}.json` and `packages/params/seeds.json` (due 11/12)
- [ ] `[Đăng, Bảo]` Add `scripts/run_analysis.py` and verify `T1-01` (BAU error < 0.5%, U.S.-aligned 2050 gap ~290,288 t, deterministic SHA-256) (due 11/12)

### Track 1B: Smart contracts and functional tests (`apps/chain`, Steps 4 to 10)

- [ ] `[Bảo]` Verify `snekmate` (`access_control`, `erc1155`) compiles and deploys via Ape 0.8 on local Anvil (due 10/12)
- [ ] `[Bảo]` Implement `CredibilityIndex.vy` (`weights_packed`, `setWeights`, `lock`, `computeCI`, `weightsOf`) (due 11/12)
- [ ] `[Bảo]` Implement `CarbonCredit.vy` (`snekmate` ERC-1155, immutable `buffer` and `minter`, `safeTransferFrom` buffer lock, `retire`, `mintIssuance`, `burnForRevoke`) (due 11/12)
- [ ] `[Bảo]` Implement `Registry.vy` (`snekmate` `access_control`, `addCertifier`, `setAffiliation`, `publishGoal`, `registerProject`, `assignCertifier`, `validate`, `submitMonitoringReport`, `verifyProject`, `approveIssuance`, `certify`, `revoke`) (due 12/12)
- [ ] `[Bảo]` Write `apps/chain/scripts/deploy.py` with read-back checks, EIP-170 bytecode size check (< 24,576 bytes), and `apps/chain/deployments/<chainId>.json` output (due 12/12; consumes `packages/params/weights.json`)
- [ ] `[Bảo]` Write `scripts/sync_abi.py` -> `packages/contracts/src/{abi.ts,addresses.ts}` (due 12/12)
- [ ] `[Minh+Dũng, Bảo]` Write and pass all 32 `T3` functional tests (`T3-01` to `T3-32`, per Week 4 Table B6) on Anvil (due 13/12, M1 gate)

### Track 1C: Centralised baseline (`apps/baseline`, I4)

- [ ] `[Minh+Dũng]` Start PostgreSQL 16 via `docker-compose.yml` (due 11/12)
- [ ] `[Minh+Dũng]` Implement SQL schema, 13 SQL functions matching contract rules, state-machine triggers, and `audit_log` (`SHA-256(prev_hash || row)`) (due 12/12)
- [ ] `[Minh+Dũng]` Configure `app_user` (execute grants only) and `superuser` roles (due 12/12)
- [ ] `[Minh+Dũng]` Implement `audit.py` hash-chain verifier and `misuse.py` 14-case driver (`T4-01..12` + `A1`, `A2`) (due 13/12; consumes `packages/params/scenarios/misuse_cases.json`)

## Week 6 pre-freeze tracks (14 to 16/12, target M2)

Track 2C (`apps/web`) starts at M1 (`14/12`) in parallel with Tracks 2A and 2B. Final benchmark CSVs run after M2 (`v0.9`) in Phase 6 so no measurement runs on stale pre-freeze code.

### Track 2A: Security, static analysis, and ablated builds

- [ ] `[Minh+Dũng, Bảo]` Implement and pass `T4-01` to `T4-12` misuse tests + Hypothesis property and stateful invariant tests (200 runs, seed 355) (due 15/12)
- [ ] `[Minh+Dũng]` Run static analysis (Slither on Vyper 0.4.3; fallback Mythril on bytecode + manual SWC checklist per Risk R5) (due 16/12)
- [ ] `[Bảo]` Implement the 3 ablated contract builds for `T2-02` (B1 any certifier, B2 self-reported timeliness/transparency) and `T2-03` (unpacked 12-slot `CredibilityIndex`) outside main deploy scripts (due 15/12)

### Track 2B: Sensitivity, robustness, and assignment scripts (author and dry-run)

- [ ] `[Đăng]` Implement and dry-run `T2-01` CI sensitivity (46 settings x 3 profiles), `T7-01` reproduction robustness (1,000 Monte Carlo), `T7-02` gaming (1,000 draws), and `T1-04` round-robin vs random (1,000 x 3 seeds) (due 16/12)

### Track 2C: Web DApp and public dashboard (`apps/web`, Step 11, 14 to 19/12)

- [ ] `[Bảo]` Connect Paper MCP and sync `b1ZhgOWyw` tokens into a `CATchain-Lite` Paper file (due 14/12)
- [ ] `[Bảo]` Design 2 reusable Paper passes (1440px desktop, 390px mobile): (1) App shell + Public audit dashboard, (2) Shared role-action template reused across Entity, Certifier, and Manager (due 15/12)
- [ ] `[Bảo]` Wire `wagmi` 2, `viem` 2, RainbowKit 2, `nuqs`, `@catchain/contracts`, and `@catchain/params` in `apps/web/src/lib/` and `services/` (due 15/12)
- [ ] `[Bảo]` Build Public pages: event-only registry totals (`getLogs`), CI history, project timeline, Web Crypto SHA-256 document checker, NYC simulation charts (`uisdk`), and `dashboard_snapshot.json` export for `T6` (due 17/12)
- [ ] `[Bảo]` Build Entity pages: publish goal, register project, submit monitoring report, retire credits, certify annual gap (due 18/12)
- [ ] `[Bảo]` Build Certifier pages (assigned queue, validate, verify) and Manager pages (assign certifier, approve issuance, revoke, weights and affiliations) (due 19/12)

### M2 freeze gate (16/12)

- [ ] `[All]` Conduct 2 h configuration freeze review (green `T3`/`T4`, locked `weights.json`/`seeds.json`, ablated builds ready) and create `git tag v0.9` (due 16/12)

## Phase 6: Frozen-tag benchmarks and end-to-end runs (17 to 20/12, target M3)

All measurements below run strictly on `git tag v0.9`.

- [ ] `[Minh+Dũng]` Run `T1-02` (14 misuse cases x 2 systems: Anvil vs PostgreSQL), `T1-03` (10,000 `eth_call` inputs), `T2-02` (I1 ablation), and `T2-03` (packing ablation) (due 18/12)
- [ ] `[Đăng]` Re-run final `T1-01`, `T2-01`, `T7-01`, `T7-02`, and `T1-04` on frozen `v0.9` and commit CSVs to `results/` (due 18/12)
- [ ] `[Bảo]` Run `T5-01` (520 tx across `N in {1, 10, 100, 1000}`) and `T5-03` (30 lifecycles) on Anvil via `scripts/bench_gas.py` (due 18/12)
- [ ] `[Bảo, All]` Configure Ape encrypted keystores per role (no raw keys in repo), collect claimed SepoliaETH, and execute Sepolia deploys + Etherscan verification (1 deploy for `T5-02` + 3 fresh deploys for `T6-02`) (due 18/12)
- [ ] `[Bảo, Minh+Dũng]` Run `T5-02` latency benchmark (120 Sepolia tx across 2 time windows vs 1,000 PostgreSQL commits) via `scripts/bench_latency.py` (due 19/12)
- [ ] `[Minh+Dũng, Bảo]` Run `T6-01` (3 fresh Anvil scripted E2E runs via `scripts/e2e.py`) and `T6-02` (3 fresh Sepolia DApp runs: 22-action checklist, 3 MetaMask wallets, `dashboard_snapshot.json` vs Python `getLogs` reconciliation) (due 20/12)
- [ ] `[All]` Aggregate and verify all raw CSVs, logs, and figures in `results/` via `scripts/evaluate.py` (due 20/12, M3 gate)

## Week 7: Buffer and final delivery (21 to 24/12, target M4)

- [ ] `[All]` Week 7 buffer (26 h): reruns, faucet recovery, bug fixes (21 to 22/12)
- [ ] `[All]` Compare measured `results/*.csv` against Week 4 Table 11 expected values and document all deviations (due 22/12)
- [ ] `[Minh+Dũng]` Write final report draft (12 h) and presentation slides (4 h) (due 23/12)
- [ ] `[Minh+Dũng, Bảo]` Record 5 to 10 min end-to-end demo video (3 h) (due 23/12)
- [ ] `[All]` Final team review of report, slides, demo video, and repo cleanliness (due 24/12, M4 gate)

## Spec clarifications

- **32 vs 36 `T3` cases:** Week 4 Table B6 (`T3-01` to `T3-32`, 32 cases) is authoritative; Figure 3's `36 cases` label is a chart typo.
- **13 vs 14 functions in `T5-01`:** Both `addCertifier` and `setAffiliation` are implemented; `T5-01` groups them into 13 benchmark rows (`10 x 4 N x 13 = 520 tx`) matching Week 4 Table B3.
- **Pipeline runner:** `uv run scripts/*.py` replaces `make all` from Week 4 Table 6 for Windows compatibility.
- **Key management:** Sepolia scripts use Ape encrypted keystores (one account per role); do not store production or funded Sepolia private keys in `.env`.
