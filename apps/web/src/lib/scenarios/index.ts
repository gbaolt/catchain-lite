import bauSource from "../../../../../packages/params/scenarios/bau.json"
import usAlignedSource from "../../../../../packages/params/scenarios/us_aligned.json"

import type { Scenario } from "@/lib/url-state"

/**
 * NYC emissions scenarios from packages/params. These are simulation inputs,
 * kept apart from the chain reader: no on-chain total may include them.
 *
 * Quantities are integer milli-tonnes: the pinned JSON rounds every field to
 * three decimals (step3_simulate.py ROUND_DIGITS), so integers keep the
 * source precision exactly.
 */
export type ScenarioYear = {
  year: number
  observed: boolean
  emissionsMilliT: number
  goalMilliT: number
  gapMilliT: number
}

export type ScenarioSeries = {
  scenario: Scenario
  years: readonly ScenarioYear[]
  /** Last year with observed emissions; later years are projections. */
  lastObservedYear: number
  final: ScenarioYear
}

export type ScenarioResult =
  | { ok: true; series: ScenarioSeries }
  | { ok: false; scenario: Scenario; error: string }

/**
 * Each field is rounded independently, so the stored gap may differ from
 * max(0, emissions - goal) by one source unit (0.001 t), never more.
 */
export const GAP_TOLERANCE_MILLI_T = 1

const SOURCES: Record<Scenario, unknown> = {
  bau: bauSource,
  "us-aligned": usAlignedSource,
}

function toMilliTonnes(value: unknown, field: string, year: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${field} for ${String(year)} is not a non-negative number`)
  }
  const milli = Math.round(value * 1000)
  // Exact for any decimal with at most three places: both sides are the nearest double.
  if (milli / 1000 !== value || !Number.isSafeInteger(milli)) {
    throw new Error(`${field} for ${String(year)} has more than three decimals`)
  }
  return milli
}

function parseYear(raw: unknown): ScenarioYear {
  if (typeof raw !== "object" || raw === null) throw new Error("row is not an object")
  const row = raw as Record<string, unknown>
  const { year, observed } = row
  if (typeof year !== "number" || !Number.isInteger(year)) {
    throw new Error(`year ${String(year)} is not an integer`)
  }
  if (typeof observed !== "boolean") throw new Error(`observed for ${year} is not a boolean`)
  const emissionsMilliT = toMilliTonnes(row.emissions_t, "emissions_t", year)
  const goalMilliT = toMilliTonnes(row.goal_t, "goal_t", year)
  const gapMilliT = toMilliTonnes(row.gap_t, "gap_t", year)
  const expected = Math.max(0, emissionsMilliT - goalMilliT)
  if (Math.abs(gapMilliT - expected) > GAP_TOLERANCE_MILLI_T) {
    throw new Error(`gap_t for ${year} does not equal max(0, emissions_t - goal_t)`)
  }
  return { year, observed, emissionsMilliT, goalMilliT, gapMilliT }
}

/** Parses one pinned scenario file. Throws on any shape or arithmetic mismatch. */
export function parseScenario(scenario: Scenario, source: unknown): ScenarioSeries {
  if (!Array.isArray(source) || source.length === 0) {
    throw new Error("scenario file is not a non-empty array")
  }
  const years = source.map(parseYear)
  for (let i = 1; i < years.length; i++) {
    if (years[i].year !== years[i - 1].year + 1) {
      throw new Error(`years are not consecutive at ${years[i].year}`)
    }
    if (years[i].observed && !years[i - 1].observed) {
      throw new Error(`observed year ${years[i].year} follows a projection`)
    }
  }
  const observed = years.filter((row) => row.observed)
  if (observed.length === 0) throw new Error("scenario has no observed years")
  return {
    scenario,
    years,
    lastObservedYear: observed[observed.length - 1].year,
    final: years[years.length - 1],
  }
}

function load(scenario: Scenario): ScenarioResult {
  try {
    return { ok: true, series: parseScenario(scenario, SOURCES[scenario]) }
  } catch (error) {
    return { ok: false, scenario, error: error instanceof Error ? error.message : String(error) }
  }
}

const RESULTS: Record<Scenario, ScenarioResult> = {
  bau: load("bau"),
  "us-aligned": load("us-aligned"),
}

/** The validated pinned scenario, or the reason it failed validation. */
export function getScenario(scenario: Scenario): ScenarioResult {
  return RESULTS[scenario]
}

export const SCENARIO_LABELS: Record<Scenario, string> = {
  bau: "Business as usual",
  "us-aligned": "US-aligned",
}

/**
 * Million tonnes to three decimals, rounded half up from milli-tonnes, as
 * exact decimal text (no float division).
 */
export function formatMegatonnes(milliT: number): string {
  const thousandthsOfMt = Math.floor((milliT + 500_000) / 1_000_000)
  const whole = Math.floor(thousandthsOfMt / 1000)
  const fraction = String(thousandthsOfMt % 1000).padStart(3, "0")
  return `${whole.toLocaleString("en-US")}.${fraction}`
}
