# NYC transport audit, 13 December 2026

Run `python -B scripts/results/final_nyc.py` from the repository root with Python 3.10+.
The script reads local files only. It regenerates `audit.json` with full precision results
and SHA-256 hashes of its text inputs after normalizing CRLF to LF to match Git. Preserve the original JSON to compare hashes on replay.
The report rounds only for display unless stated. References use commit
`b699b606f0114140c01e25346fbc55d50f81b7cc`. The raw files record run date
2026-12-10, code a33a91b and workbook 5bc457c. See `apps/analysis/data_issues.md`
for the workbook hash and issues 1 through 3 and 7.

## 11. Break-even reductions

Per `results/DEVIATIONS.md` entry 9 and `apps/analysis/src/catchain_analysis/model.py`
(goal, project_us), start at the BAU sheet observation of 12,590,000 t in 2023.
The US sheet instead lists 13,414,200 t and typed projections that cross in 2048.
The recomputed path never crosses through 2050. Its 3,530,991.527794 t in 2050
exceeds G = 0.5 × 16,210,000 × 0.9552^20 = 3,240,703.475523 t by
290,288.052271 t (`results/raw/T1-01_summary.csv`, us_2050 and us_crossing).

Bisection on [0, 0.1] gives d = 0.00302638568859664. Both factors decrease
and stay positive on this bracket, so the solution is unique there. Add
0.302638569 percentage points to both annual reductions. Use 5.242638569%
for 2024 through 2030 and 4.782638569% for 2031 through 2050.
Substitution gives 12,590,000 × (0.9506 − d)^7 × (0.9552 − d)^20 =
3,240,703.475523 t. The absolute residual is below 0.000001 t.
Annual iteration agrees. A constant 1 − (G / 12,590,000)^(1/27) =
4.902111816% reaches the same endpoint. These are scenario thresholds.

## 12. Historical comparison

All reductions use a positive sign for falling emissions. Conventional signed
emissions CAGR is the negative of the reduction CAGR shown here.

| Series | 2005 t | 2023 t | Total decline | Reduction CAGR | Arithmetic mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| Workbook | 16,210,000 | 12,590,000 | 22.331894% | 1.394220% | 1.129673% |
| Comptroller dashboard | 16,200,000 | 12,580,000 | 22.345679% | 1.395192% | 1.128432% |
| MOCEJ as quoted in survey [20] | unavailable | unavailable | about 22% | about 1.37% | unavailable |

The workbook exceeds the dashboard by 10,000 t at each endpoint. Annual differences
range from −10,000 to +30,000 t. Dashboard values use tCO2e. The workbook labels
tonnes of carbon emissions. Gas coverage, accounting boundaries and common inventory
revision remain unconfirmed. Treat differences as numerical checks only.

For each full series use 19 observations and 18 changes. Reduction CAGR is
1 − (E2023/E2005)^(1/18). The arithmetic mean averages 1 − E[t]/E[t−1]
over 2006 through 2023, including increases. The model rounds that mean as a
fraction to four decimals, yielding 0.0113 for BAU. It uses all annual changes
without fitting a regression. See `mean_reduction_rate`, `bau_rate` and
`results/raw/T7-01_windows.csv` key window_2005_2023. The survey's rounded
decline implies 1 − 0.78^(1/18) ≈ 1.37%. Both observed declines round to 22%.
This agreement cannot establish exact endpoints or recover the annual mean.

### Evidence and retrieval

Access date for all checks was 2026-12-13 in Vietnam. `excerpts.txt` preserves
the survey passage and references, dashboard source, query and chart units, and
the Data.gov JSON-LD record. Original source hashes below are SHA-256.

* Workbook filter in `apps/analysis/data/emissions_nyc.csv` uses actual and
  observed=True. Check 2006 through 2023 against T1-01_runs.csv, bau_emissions,
  sheet_t. The model supplies the 2005 baseline.
* [NYC Comptroller dashboard](https://comptroller.nyc.gov/services/for-the-public/nyc-climate-dashboard/emissions/)
  HTML hash `cfe724449fe1d4d70d72927926b759cda14d9322ebd72d6bef6480a282c98b9f`.
  [Emissions sheet CSV](https://docs.google.com/spreadsheets/d/1f_anvwKsgN3W_lSKo5ZjbWGPrJLJSh2sejhukmP4t54/gviz/tq?sheet=Emissions&headers=1&tqx=out:csv)
  saved as `comptroller.csv` covers 2005 through 2024. Select Transportation
  for 2005 through 2023 and multiply displayed million metric tons CO2e by
  1,000,000. Values have two decimals in millions. The dashboard credits MOCEJ.
* [Data.gov](https://catalog.data.gov/dataset/nyc-greenhouse-gas-emissions-inventory)
  HTML hash `d4a271826078da5297e7a0030e43b2b89bff55893ef0b51b48586f7c72675113`
  confirms [wq7q-htne](https://data.cityofnewyork.us/d/wq7q-htne) modified
  2026-04-21. The listing and [CSV](https://data.cityofnewyork.us/api/v3/views/wq7q-htne/export.csv?accessType=DOWNLOAD)
  returned HTTP 403 at NYC. No row filter could run. Pending direct check needs
  citywide transportation totals for each calendar year 2005 through 2023
  in tCO2e from one revision, excluding municipal inventory and duplicate subtotals.
* Parent file `QinShiHuang_khao_sat_du_lieu.pdf`, pages 1, 5 and 6,
  hash `ac355cddb0925fa5e47ed9d5ae67699af40a12589a8e9781ac87794ca4e368d8`.
  [Methodology 2023](https://www.nyc.gov/assets/climate/downloads/pdfs/GHG%20Inventory%20Methodology%202023.pdf)
  and [MOCEJ 2023 inventory presentation dated 2025-01-13](https://www.nyc.gov/assets/climate/downloads/pdfs/2023_GHG_Inventory_MOCEJ_Climate_Knowledge_Exchange_Meeting_1.13.25.pdf)
  returned HTTP 403. The survey reports a 25% transportation share in 2023
  and a 22% decline since 2005. Only the latter enters the calculation.

## 13. Archived T7-01 uncertainty

`scripts/experiments/analysis_experiments.py` lines 297 through 341 specify
one normal epsilon per seed with mean zero and SD 0.03. Multiply the 2023
start by 1 + epsilon and hold both rates and goals fixed. The 3% is one SD.
322 of 1,000 archived perturbations exceed 3% in magnitude. Sample mean is
0.001458479 and sample SD is 0.029486244. The code establishes the distribution.
No random numbers were generated to check seed provenance.

All seeds 1000 through 1999 occur once in `results/raw/T7-01_montecarlo.csv`.
All starts, gaps and first crossings agree with the archived epsilon values.
Seed 1759 alone crosses, first in 2024. For gap_2050_t, sort gaps and interpolate
at zero-based index (n − 1)p. The 2.5th, 50th and 97.5th percentiles are
102,385.135, 291,702.429 and 504,624.808 t. The outer pair gives the central
95% empirical interval conditional on this perturbation. It describes the
spread of simulated gaps. The confidence interval for their mean is separate.

At b699b60, `scripts/results/tables.py` lines 426 through 438 compute the
quantiles in tonnes, matching `results/processed/Tab_T7_robustness.csv` key
mc_gap_2050_t. `scripts/results/figures.py` lines 153 through 165 divide by
1,000 for a 40-bin histogram in kt with lines at zero and 290.288 kt.
The figure draws no percentile bounds.
