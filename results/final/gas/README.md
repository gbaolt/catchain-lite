# Gas evidence for Tables 8 and 9

Run python -B results/final/gas/calculate.py in the project environment from the repository root. It reads saved responses offline, rewrites only trace.csv and cost.csv here and prints input hashes for comparison with SHA256SUMS. The script normalizes CRLF to LF before hashing text inputs to match the Git blobs. The checkout is b699b60. Both raw files identify the 2026-12-10 Anvil run at a33a91b.

## Reconciliation

See scripts/experiments/chain_experiments.py lines 279 to 380 and results/DEVIATIONS.md entries 5 and 6. T5-01 has 14 function names and 16 comparisons after splitting transfer and retirement by state. T5-03 reuses the same projects. After N preloads, zero-based call i maps to project N + i + 1, account 6 + (i mod 4) and year 2031 + i. The runner reads workload_N10.json at every N.

Each trace.csv row lists seven included gas amounts in order, the excluded retire_overwrite, calculated sum and recorded lifecycle. All 40 sums match. Transfers, the second retirement, later top-ups, certification and revocation are outside the sum. The runner strips the overwrite suffix. The state column identifies the repeated call.

Table 9 gives observed minima and maxima by branch and count per N. Call 0 has the first entity report and locks weights. Calls 1 to 3 have first reports with locked weights. Calls 4 to 9 have later reports. Met means verified_t reaches expected_t (Registry.vy lines 338 to 356). Calls 6 to 8 meet that threshold. Differences also include simultaneous changes such as the first assignment. They cannot isolate a causal cost for locking. The mean weights all ten projects equally. Every included retirement writes a new entity-year. The old-year row below the rule measures only the extra one-tonne retirement. No old-year lifecycle was measured.

## USD per verified tonne of CO2e

Both responses were retrieved 2026-12-13 UTC for the 2026-12-10 UTC price scenario.

* [Coinbase Exchange ETH-USD daily candles](https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=86400&start=2026-12-10&end=2026-12-11) in eth-usd.json. Select UTC midnight bucket 1796860800 and its close (index 4), 1,448.06 USD/ETH. Ignore the next-day bucket.
* [Blockscout Ethereum mainnet block 26599655](https://eth.blockscout.com/api/v2/blocks/26599655) in block.json. [Last block at or before noon UTC](https://eth.blockscout.com/api?module=block&action=getblocknobytime&timestamp=1796904000&closest=before), timestamp 11:59:59Z. Across 195 transactions execution fees equal base fee times gas used plus priority fees. Exclude separate blob fees. Divide 8,365,250,925,897,073 wei by 16,929,532 gas and by 10^9 for 0.494121805960 effective gwei/gas. This single-block snapshot illustrates a mainnet price. It cannot establish a daily average or a fee paid on Anvil.

Registry.vy lines 374 to 385 split verified_t into reward and buffer. Sum both parts of gross issuance for the same ten projects per N, 28,614 verified tCO2e. This measures lifecycle cost per verified tonne, distinct from cost per tonne retired or per reward token.

At N=1, 9,051,768 gas / 10 rounds to 905,177 gas per lifecycle. Multiply the unrounded total by effective gwei/gas, 10^-9 ETH/gwei and 1,448.06 USD/ETH to obtain USD 6.47670314. Divide by 28,614 for USD 0.00022634735 per verified tCO2e. See cost.csv for all four sizes.
