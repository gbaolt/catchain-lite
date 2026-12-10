"""Step 1: verify the pinned workbook, melt it to emissions_nyc.csv, and log anomalies.

Series written (46 years x 7 series = 322 rows):

- ``actual``: BAU sheet 'Actual Carbon emission/ton' row (observed for year <= 2023).
- ``bau_emissions``, ``bau_goal``, ``bau_tokens``: BAU sheet rows 'Actual Carbon emission/ton',
  'Baseline carbon emissions', 'Token for certification'.
- ``us_emissions``, ``us_goal``, ``us_tokens``: the same rows of the 'US-aligned scenario' sheet.

``observed`` is True only for the ``actual`` and ``bau_emissions`` series in years <= 2023,
because those cells hold reported NYC inventory values. The US-aligned sheet's 'actual' row is
a hand-entered path (see data_issues.md), so it is never marked observed.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from pathlib import Path

import openpyxl

from catchain_analysis import model
from catchain_analysis.common import (
    DATA_ISSUES_MD,
    EMISSIONS_CSV,
    WORKBOOK_PATH,
    WORKBOOK_SHA256,
    sha256_file,
    write_text,
)

SERIES = ("actual", "bau_emissions", "bau_goal", "bau_tokens", "us_emissions", "us_goal", "us_tokens")
LABEL_ACTUAL = "Actual Carbon emission/ton"
LABEL_GOAL = "Baseline carbon emissions"
LABEL_TOKENS = "Token for certification"
LABEL_BASE_TOKENS = "Base tokens"
LABEL_RATE = "Annual CO2 reduction rate"


class WorkbookHashError(RuntimeError):
    pass


@dataclass(frozen=True)
class Workbook:
    bau: dict[str, dict[int, float | None]]
    us: dict[str, dict[int, float | None]]
    sim_result_us: dict[int, float | None]
    sim_result_bau: dict[int, float | None]
    bau_formulas: dict[str, dict[int, str | None]]
    us_formulas: dict[str, dict[int, str | None]]
    bau_rate_label_2031: float | None


def verify_hash(path: Path = WORKBOOK_PATH, expected: str = WORKBOOK_SHA256) -> str:
    actual = sha256_file(path)
    if actual != expected:
        raise WorkbookHashError(f"SHA-256 mismatch for {path.name}: expected {expected}, got {actual}")
    return actual


def _sheet_rows(ws) -> tuple[dict[int, int], dict[str, int]]:
    """Map year -> column index from row 2 and label -> first row index from column B."""
    year_cols: dict[int, int] = {}
    for cell in ws[2]:
        if isinstance(cell.value, (int, float)) and 2005 <= cell.value <= 2050:
            year_cols[int(cell.value)] = cell.column
    labels: dict[str, int] = {}
    for row in ws.iter_rows(min_col=2, max_col=2):
        cell = row[0]
        if isinstance(cell.value, str) and cell.value.strip() not in labels:
            labels[cell.value.strip()] = cell.row
    if sorted(year_cols) != model.YEARS:
        raise ValueError(f"sheet {ws.title!r}: unexpected year header {sorted(year_cols)}")
    return year_cols, labels


def _read_rows(ws, labels_wanted: tuple[str, ...]) -> dict[str, dict[int, object]]:
    year_cols, labels = _sheet_rows(ws)
    out: dict[str, dict[int, object]] = {}
    for label in labels_wanted:
        if label not in labels:
            raise ValueError(f"sheet {ws.title!r}: missing row {label!r}")
        r = labels[label]
        out[label] = {y: ws.cell(row=r, column=c).value for y, c in year_cols.items()}
    return out


def load_workbook(path: Path = WORKBOOK_PATH) -> Workbook:
    wanted = (LABEL_ACTUAL, LABEL_RATE, LABEL_GOAL, LABEL_BASE_TOKENS, LABEL_TOKENS)
    values = openpyxl.load_workbook(path, data_only=True, read_only=False)
    formulas = openpyxl.load_workbook(path, data_only=False, read_only=False)
    bau = _read_rows(values["BAU scenario"], wanted)
    us = _read_rows(values["US-aligned scenario"], wanted)
    bau_f = _read_rows(formulas["BAU scenario"], wanted)
    us_f = _read_rows(formulas["US-aligned scenario"], wanted)

    sim = values["Token simulation result"]
    sim_us: dict[int, float | None] = {}
    sim_bau: dict[int, float | None] = {}
    for year, us_tok, bau_tok in sim.iter_rows(min_row=2, max_col=3, values_only=True):
        if isinstance(year, (int, float)):
            sim_us[int(year)] = us_tok
            sim_bau[int(year)] = bau_tok

    # Row 1 'Ideal annual reduction rate' label above 2031 (column AC).
    bau_year_cols, _ = _sheet_rows(values["BAU scenario"])
    label_2031 = values["BAU scenario"].cell(row=1, column=bau_year_cols[2031]).value

    def as_str(d):
        return {k: {y: (v if isinstance(v, str) and v.startswith("=") else None) for y, v in row.items()} for k, row in d.items()}

    return Workbook(
        bau={k: dict(v) for k, v in bau.items()},
        us={k: dict(v) for k, v in us.items()},
        sim_result_us=sim_us,
        sim_result_bau=sim_bau,
        bau_formulas=as_str(bau_f),
        us_formulas=as_str(us_f),
        bau_rate_label_2031=label_2031,
    )


def melt(wb: Workbook) -> list[tuple[int, str, float | None, bool]]:
    src = {
        "actual": wb.bau[LABEL_ACTUAL],
        "bau_emissions": wb.bau[LABEL_ACTUAL],
        "bau_goal": wb.bau[LABEL_GOAL],
        "bau_tokens": wb.bau[LABEL_TOKENS],
        "us_emissions": wb.us[LABEL_ACTUAL],
        "us_goal": wb.us[LABEL_GOAL],
        "us_tokens": wb.us[LABEL_TOKENS],
    }
    rows = []
    for year in model.YEARS:
        for series in SERIES:
            raw = src[series][year]
            value = None if raw is None else float(raw)
            if value is None and series.endswith("_goal") and year == 2005:
                value = float(model.goal(2005))  # empty in the sheet; G_2005 = E0 by Suppl. Eq. 2
            if value is None and not (series.endswith("_tokens") and year == 2005):
                raise ValueError(f"unexpected empty cell: {series} {year}")
            observed = series in ("actual", "bau_emissions") and year <= model.OBSERVED_LAST_YEAR
            rows.append((year, series, value, observed))
    return rows


def _fmt(value: float | None) -> str:
    if value is None:
        return ""
    if float(value).is_integer():
        return str(int(value))
    return repr(float(value))


def write_emissions_csv(rows, path: Path = EMISSIONS_CSV) -> Path:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["year", "series", "value_t", "observed"])
    for year, series, value, observed in rows:
        writer.writerow([year, series, _fmt(value), "True" if observed else "False"])
    return write_text(path, buf.getvalue())


def check_anchor_values(rows) -> None:
    actual = {y: v for y, s, v, _ in rows if s == "actual"}
    assert actual[2005] == 16_210_000, f"E[2005] = {actual[2005]}"
    assert actual[2023] == 12_590_000, f"E[2023] = {actual[2023]}"
    if len(rows) != 322:
        raise AssertionError(f"expected 322 rows, got {len(rows)}")


def _n(v) -> str:
    return f"{v:,.0f}"


def find_anomalies(wb: Workbook) -> list[str]:
    """Return markdown bullet items describing every spreadsheet anomaly found."""
    issues: list[str] = []
    bau_e = wb.bau[LABEL_ACTUAL]
    us_e = wb.us[LABEL_ACTUAL]
    goals = model.goal_path()

    # 1. US-aligned 'actual' row is not the observed series.
    diff_years = [y for y in range(2006, 2024) if us_e[y] != bau_e[y]]
    if diff_years:
        worst = max(diff_years, key=lambda y: abs(us_e[y] - bau_e[y]) / bau_e[y])
        issues.append(
            f"US-aligned sheet 'Actual Carbon emission/ton' differs from the observed BAU-sheet row in "
            f"{len(diff_years)} of 18 years 2006-2023 (first {diff_years[0]}, last {diff_years[-1]}). "
            f"2006-2020 follow E0*(1-0.0123)^k rounded to 100 t (a goal-like smoothed path), not inventory data. "
            f"Largest gap {worst}: {_n(us_e[worst])} vs observed {_n(bau_e[worst])} "
            f"({(us_e[worst] - bau_e[worst]) / bau_e[worst]:+.1%}). The sheet's 2023 value is {_n(us_e[2023])}, "
            f"not the observed {_n(bau_e[2023])}."
        )

    # 2. US-aligned 2024+ values are typed in and do not follow the stated rates.
    hard_coded = [y for y in range(2024, 2051) if wb.us_formulas[LABEL_ACTUAL][y] is None]
    rates = {y: (us_e[y - 1] - us_e[y]) / us_e[y - 1] for y in range(2024, 2051)}
    issues.append(
        f"US-aligned sheet 2024-2050 'actual' cells are typed constants ({len(hard_coded)} of 27 have no formula). "
        f"The 'Annual CO2 reduction rate' row states 4.94% (2024-2030) and 4.48% (2031-2050), but the implied "
        f"year-on-year reductions of the typed values range from {min(rates.values()):.2%} to {max(rates.values()):.2%} "
        f"(2024: {rates[2024]:.2%}, 2050: {rates[2050]:.2%}). The path is not E_2023*(1-r)^k."
    )

    # 3. US-aligned tab crosses the goal; recomputed path does not.
    us_cross = next((y for y in range(2024, 2051) if us_e[y] <= goals[y]), None)
    us_path = model.project_us(bau_e)
    our_cross = model.first_crossing(us_path, goals)
    issues.append(
        f"Because of anomaly 2, the US-aligned tab's own path falls below the goal in {us_cross} "
        f"(E={_n(us_e[us_cross])}, G={_n(goals[us_cross])}). The path recomputed from observed E_2023="
        f"{_n(bau_e[2023])} at the stated rates never crosses (first crossing: {our_cross}); its 2050 gap is "
        f"{_n(us_path[2050] - goals[2050])} t."
    )

    # 4. abs() instead of max(0, .)
    bau_neg = [y for y in range(2006, 2051) if wb.bau[LABEL_BASE_TOKENS][y] > 0]
    us_neg = [y for y in range(2006, 2051) if wb.us[LABEL_BASE_TOKENS][y] > 0]
    issues.append(
        "'Token for certification' is =ABS(G-E) on both scenario sheets, so years where emissions are already "
        "below the goal still create tokens. CATchain-Lite uses T_t = max(0, E_t - G_t). Affected years: "
        f"BAU {bau_neg} (tokens {[_n(wb.bau[LABEL_TOKENS][y]) for y in bau_neg]}); "
        f"US-aligned tab {us_neg[0]}-{us_neg[-1]} ({len(us_neg)} years)."
        if us_neg
        else "abs() used for tokens."
    )

    # 5. Token simulation result sheet: US column is a different series with hand edits.
    sim_us = wb.sim_result_us
    same_as_bau = [y for y in range(2006, 2024) if sim_us[y] == wb.sim_result_bau[y]]
    edits = []
    for y in range(2024, 2051):
        ours = model.tokens(us_path[y], goals[y])
        sheet = sim_us[y]
        if sheet is None or abs(sheet - ours) > 1e-6 * max(1.0, ours):
            edits.append(f"{y}: sheet {_n(sheet)} vs recomputed {_n(ours)}")
    issues.append(
        "'Token simulation result' column 'Tokens for certification in US-aligned scenario' is not the US-aligned "
        f"tab's token row. For 2006-2023 it repeats the BAU tokens ({len(same_as_bau)} of 18 years identical); for "
        "2024-2045 it equals the recomputed path from observed E_2023 at 4.94%/4.48% (max(0, E-G)). It departs "
        "from that path in these years: " + "; ".join(edits) + ". 2046 equals the 2045 value minus 200,000; "
        "2047 copies the US-aligned tab's 2047 token value (55,228); 2048-2050 are typed zeros. These are hand edits."
    )

    # 6. BAU sheet label typo.
    if wb.bau_rate_label_2031 is not None and abs(wb.bau_rate_label_2031 - model.GOAL_RATE_3) > 1e-12:
        issues.append(
            f"BAU sheet row 1 'Ideal annual reduction rate' shows {wb.bau_rate_label_2031} above 2031, but the goal "
            f"formulas from 2031 use 0.0448 (the US-aligned sheet shows 0.0448). Label-only typo; values are unaffected. "
            "The BAU sheet also has a stray cell '1.0494' in the duplicated 'Actual Carbon emission/ton' block below the "
            "notes (row 11-12)."
        )

    # 7. BAU rate rounding.
    r_raw = model.mean_reduction_rate(bau_e, 2005, 2023)
    issues.append(
        f"BAU projection uses a hard-coded 0.0113 in every 2024-2050 formula (=prev*(1-0.0113)); the sheet's own "
        f"AVERAGE(D4:U4) is {r_raw:.6f}. The rounding is consistent with round(r, 4) and is reproduced exactly."
    )

    # 8. Goal row derived from hard-coded E0.
    issues.append(
        "Goal row 'Baseline carbon emissions' multiplies the 'Target carbon reduction rate' row by a hard-coded "
        "16210000 instead of referencing the 2005 actual cell; values match E0 = 16,210,000 so results are unaffected."
    )

    # 9. US-aligned stray row and missing 2005 cells.
    issues.append(
        "US-aligned sheet has an empty '2005 carbon emission' row (row 3) that shifts every series down one row "
        "relative to the BAU sheet, and a duplicate partial copy of the 2026-2050 token row (row 11). 2005 goal and "
        "token cells are empty on both sheets. emissions_nyc.csv fills the 2005 goal with G_2005 = E0 = 16,210,000 "
        "(Suppl. Eq. 2 at k=0) and leaves the 2005 tokens empty."
    )
    return issues


def write_data_issues(wb: Workbook, path: Path = DATA_ISSUES_MD) -> Path:
    lines = [
        "# Data issues in `Data used for simulation.xlsx`",
        "",
        "Generated by `catchain_analysis.step1_clean` from the pinned workbook "
        f"(SHA-256 `{WORKBOOK_SHA256}`, commit 5bc457c). Do not edit by hand.",
        "",
    ]
    for i, item in enumerate(find_anomalies(wb), start=1):
        lines.append(f"{i}. {item}")
    return write_text(path, "\n".join(lines))


def main() -> list[Path]:
    verify_hash()
    wb = load_workbook()
    rows = melt(wb)
    check_anchor_values(rows)
    return [write_emissions_csv(rows), write_data_issues(wb)]


if __name__ == "__main__":
    for p in main():
        print(p)
