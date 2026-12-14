# Dashboard verification

This file is the evidence that the public dashboard matches one Anvil deployment. The browser's figures are checked against Python log sums for the same contracts and block range.

## Run it

```sh
# From apps/web. Ports 8545 and 3217 must be free.
node e2e/anvil/run-loaded.mjs          # loaded run: Anvil, seed, sync ABI, build, Playwright
pnpm exec playwright test --workers=2 --retries=0   # default run: no deployment
```

`run-loaded.mjs` does the following:

1. It starts a fresh Anvil with the public test mnemonic and 30 accounts.
2. It runs `anvil/seed_lifecycle.py` under `uv run --package catchain-chain`. That script writes the temporary `apps/chain/deployments/31337.json` and `e2e/.artifacts/anvil-evidence.json`.
3. It runs `packages/contracts/sync_abi.py`.
4. It runs Playwright with 2 workers and no retries.

When the run ends, fails or is interrupted, the script stops the running step and Anvil and waits until every process in their trees has exited. Only then does it restore `packages/contracts/src/{abi,deployments}.ts` and delete `31337.json`. It refuses to start if either port is in use or if `31337.json` already exists. `e2e/.artifacts/` is git-ignored. Interrupted cleanup is tested below.

The seed script repeats one T6-01 run from `scripts/experiments/chain_experiments.py:394`. It reads `eth_getLogs` over plain JSON-RPC and decodes the event data words by hand. It shares no code with Ape's event decoding or with the web reader. It then applies the T6-01 checks from `chain_experiments.py:476` to its own sums and exits non-zero if any check fails.

## Reconciliation, Anvil 31337

The run was on 2026-12-14 and stacks on `dashboard/registry-history` at `f7cef24`. Anvil's deployer is deterministic, so every fresh run produces the same addresses and block range. Block hashes change between runs because block timestamps change.

| Item | Value |
| --- | --- |
| CredibilityIndex | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| CarbonCredit | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| Registry | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| Manager (Anvil account 0) | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` |
| Start block (head before deploy) | 0 |
| Deploy block (`deployBlock`) | 1 |
| End block | 105 |
| End block hash, this run | `0xaf1e29f0a178934b723f764c7176cdea467d3c06e22df371d0682847d250a257` |

The dashboard reads the same range. The heading shows "Reconciliation · Block 105".

| Figure | Python log sum | Browser, 1440 px | Browser, 390 px |
| --- | --- | --- | --- |
| Gross issued (reward + buffer) | 27,916 | 27,916 | 27,916 |
| Reward issued | 20,050 | 20,050 | 20,050 |
| Buffer issued | 7,866 | 7,866 | 7,866 |
| Retired | 3,107 | 3,107 | 3,107 |
| Revoked, reward burned | 2,024 | 2,024 | 2,024 |
| Revoked, locked buffer burned | 0 | 0 | 0 |
| Outstanding | 22,785 | 22,785 | 22,785 |

| T6-01 check | Expected | Observed |
| --- | --- | --- |
| ProjectRegistered events | 10 | 10 |
| CreditsIssued events | 9 | 9 |
| Revoked events | 1 | 1 |
| Retired events | at least 4 | 4 |
| Certified events | 2 | 2 |
| Sum minted from events equals sum of verified_t | 27,916 | 27,916 |
| Sum minted from events equals sum minted from state | 27,916 | 27,916 |
| PDD hashes match documents (logs and state) | true | true |

The browser counts line reads "10 registrations, 9 issuances, 2 certifications, 4 retirements, 1 revocation". The archived first run (`results/processed/Tab_T6-01_e2e.csv`) also minted 27,916. The browser is compared against each fresh run's own sums, not against that constant.

Sepolia 11155111 has no real deployment, so no Sepolia reconciliation is recorded. With no deployment, `?network=sepolia` shows "Deployment unavailable", and the loaded run asserts this.

## What the loaded run checks

`reconciliation.spec.ts` runs these checks at 1440 px and 390 px:

- Registry totals, retired and revoked lines, outstanding and event counts equal the Python sums.
- The project list shows 5 rows on desktop and 3 below 48rem. REJECTED (#1) and REVOKED (#10) appear as text.
- With `state=ISSUED&sort=issued-desc` on page 2, opening a row carries `from=<one-based row>` into the project URL. Back reopens the list with that row on screen. "Back to registry" links to `...from=<row>#project-<id>`, the row is in view, and the app drops the hash afterwards.
- CI history opens project #10. "Back to registry" links to `?tab=ci-history#issuance-10` and the row is in view.
- The PDF check matches the registered PDD bytes and rejects other bytes. No request carries either file in raw, base64, hex or URL-encoded form. The real Mismatch badge reads at 4.5:1 or better in both themes.
- With the RPC aborted, the page shows "Could not load registry" with Retry and no zeros. Retry after the RPC returns shows the same gross total.
- The NYC simulation renders while the RPC is aborted.
- Every release screen has zero horizontal overflow in light and dark mode. Screens are saved to `.artifacts/screens/`.

The default run (no deployment) still checks "Deployment unavailable" for the registry and CI tabs. The two default checks that need a missing deployment skip in the loaded run. The loaded-only checks skip in the default run.

## StateBadge contrast

Reproduced: the light-mode REJECTED badge measured 3.97:1. The destructive badge draws `text-destructive` on its own 10% tint. `components/state-badge.tsx` now gives REJECTED and REVOKED a solid `bg-destructive` with `text-background` in light mode. Dark mode keeps the destructive tint and text. Both are existing preset tokens, and the badge keeps `data-variant="destructive"`.

The run measured text against the composited background at five places: the registry list filtered to each state, the CI history row and both project headers.

| Theme | REJECTED | REVOKED |
| --- | --- | --- |
| Light | 4.77:1 | 4.77:1 |
| Dark | 5.35:1 | 5.35:1 |

## Visual comparison with the approved frames

The frames are the local Doop designs (`CATchain-Lite Doop/designs/01` to `04` and `06`), rendered with the adjacent `lyra-tokens.json`. They were compared side by side with the loaded-run screenshots at 1440 px and 390 px in both themes. The frames use invented data (block 842, project #09), so numbers and ids differ by design. The header, tabs, metric grid, credit split bar and table column order follow the frames. The differences below are the exceptions.

| Screen | Width | Frame | App |
| --- | --- | --- | --- |
| Registry | both | One state select; list starts at #09 | State and sort selects; default sort is ID ascending. The URL contract requires the sort control. |
| Registry | both | Only "Next" on page 1 | "Previous", disabled on page 1, and "Next", enabled while more pages exist |
| Registry | both | Reconciliation is a disclosure with a caret | Reconciliation is an open section with the same content |
| Registry | both | Split legend has square swatches and "80% reward" | Line swatches with percent and tCO2e amounts |
| Registry | 390 | "Through block" above the metrics | "Through block" beside the title |
| Registry | 390 | Search and state select share one row | Search is full width; state and sort share the next row |
| Registry | 390 | Year at the right of the card; reward and buffer at opposite edges | Year beside the entity address; reward and buffer grouped at the left |
| Registry, CI, project | both | Light REVOKED badge uses the pale tint | Solid destructive fill. This is the contrast fix above; the frame's tint measures 3.97:1. |
| Project | both | Issued project; criteria named Timeliness, Fulfillment, Transparency | Codes TIME, FULF and TRAN in a table with Criterion, Source, Score and Percent |
| Project | both | No split bar in the issuance band | Credit split bar in the band |
| Project, revoked | both | Frame 06 shows a revoked lifecycle summary | The band adds revocation lines: burned from entity, burned from buffer and reason hash |
| Project | both | Default document is the monitoring report | Default document is the verification report, under a "Recorded document" label |
| CI history | both | Records table has no reward or buffer columns | Reward and Buffer (locked) columns, "Credits in tCO2e". Rule 7 asks for the split in every view. |
| CI history | 390 | Block and Percent columns shown; every chart label shown | Block and Percent hidden to fit Reward and Buffer; chart labels every second issuance |
| NYC | both | Annual gap lists 8 selected years | Annual gap lists every year from 2005 to 2050, so the page is taller. Values match on shared years. |

None of these block release. The StateBadge and PDF outcome fills are the only deviations this PR adds.

## PDF Mismatch contrast

The coordinator widened this PR's scope to `features/project/document-check.tsx` for this badge only. The live UI review measured Mismatch at 3.63:1 light and 3.84:1 dark, where the destructive tint sits on the muted result panel. Destructive outcome badges now use a solid `bg-destructive` with `text-background` in both themes. The badge keeps `data-variant="destructive"`, and hashing still happens only in the browser. "File error" uses the same `destructive` branch, so it gets the same fill.

The loaded run uploads bytes that differ from the registered PDD and measures the resulting badge in both themes (`contrast-mismatch-*.json`):

| Theme | 1440 px | 390 px |
| --- | --- | --- |
| Light | 4.77:1 | 4.77:1 |
| Dark | 6.89:1 | 6.89:1 |

## Interrupted cleanup

`node e2e/anvil/interrupt-check.mjs` starts the real runner with an IPC channel. It interrupts the run at two stages, each one confirmed by the runner's own IPC report of which step is running:
- during seeding, while the seed process is alive and before it writes the deployment file
- under Playwright, once the next server on 3217 serves the seeded build, with the generated files and `31337.json` in place

Before interrupting, it records the runner's process tree and the processes listening on 8545 and 3217, then sends the catchable `interrupt` message. It requires the following:
- the runner acknowledges the same stage, live process ID and deployment file state when it handles the interrupt
- the runner exits with 130
- the generated files are byte-identical to before the run
- `31337.json` is gone
- every recorded process has exited
- both ports are free

If the checker itself fails, it still interrupts the runner and waits for it. If the checker disconnects or a report fails to send, the runner starts cleanup on its own. Once cleanup begins, the runner starts no further step, so nothing can rewrite a restored file. The summary is written to `.artifacts/interrupt-check.json`.

| Stage | Processes recorded | Files in place at the interrupt | Cleanup | Result |
| --- | --- | --- | --- | --- |
| Seeding | runner and 4 descendants: Anvil, the seed step and its children | no | 2.0 s | pass |
| Playwright | runner and 13 descendants, Anvil and next server included | yes, then restored | 3.0 s | pass |
| Seeding, 2 more runs | runner and 4 descendants each | no | 1.9 s | pass |

The first version waited only for each direct child to exit. One seeding interrupt in six then left a grandchild alive after the runner exited. The runner now reads each tree before killing it and polls until every member has exited, and it names any survivor after 15 s. No run has failed since that change.

### Platform limits

- On Windows, Node receives only Ctrl+C (SIGINT). `taskkill` cannot send SIGTERM or SIGHUP that Node can catch, so the IPC `interrupt` message is the tested route. It runs the same cleanup function as the signal handlers.
- On POSIX, each step leads its own process group. Cleanup sends SIGTERM to the group, then SIGKILL to the group and to any survivor after 15 s. The POSIX path was reviewed but not run here; the checks above ran on Windows 11.
- SIGKILL of the runner itself, or a power loss, skips all cleanup. Afterwards run `git checkout -- packages/contracts/src` and delete `apps/chain/deployments/31337.json`. The next run's preflight refuses to start while that file exists or a port is busy.

## Commands run on the final tree

| Command | Result |
| --- | --- |
| `pnpm --filter web lint` | pass |
| `pnpm --filter web typecheck` | pass |
| `pnpm --filter web test` (Vitest) | 18 files, 188 tests pass |
| `node --import ./src/lib/chain/test/register.mjs --test "src/lib/chain/**/*.test.ts"` | 44 tests pass |
| `pnpm --filter web build` | pass |
| `playwright test --workers=2 --retries=0` (default) | 18 pass, 24 skipped (loaded only) |
| `node e2e/anvil/run-loaded.mjs` | 38 pass, 4 skipped (no-deployment only) |
| `node e2e/anvil/interrupt-check.mjs` | both stages pass; 2 more seeding interrupts pass |
| `git status` after the loaded run | only this PR's files; generated files restored |
