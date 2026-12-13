import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { SCENARIOS, type Scenario } from "@/lib/url-state"

import { formatMegatonnes, getScenario, parseScenario } from "./index"

const repoRoot = fileURLToPath(new URL("../../../../../", import.meta.url))
const webSrc = fileURLToPath(new URL("../../", import.meta.url))
const FILES: Record<Scenario, string> = { bau: "bau.json", "us-aligned": "us_aligned.json" }

/** Decimal text such as "16010617.0" or "596313.589" to integer milli-tonnes, without floats. */
function textToMilli(text: string) {
  const [whole, fraction = ""] = text.split(".")
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"))
}

/** Reads the pinned file as text so the expected values never pass through the adapter. */
function pinnedRows(scenario: Scenario) {
  const text = readFileSync(join(repoRoot, "packages/params/scenarios", FILES[scenario]), "utf8")
  const rows = text.match(/\{[^}]*\}/g) ?? []
  return rows.map((row) => {
    const field = (name: string) => row.match(new RegExp(`"${name}":\\s*([^,\\s}]+)`))?.[1] ?? ""
    return {
      year: Number(field("year")),
      observed: field("observed") === "true",
      emissionsMilliT: textToMilli(field("emissions_t")),
      goalMilliT: textToMilli(field("goal_t")),
      gapMilliT: textToMilli(field("gap_t")),
    }
  })
}

describe("pinned NYC scenarios", () => {
  it.each(SCENARIOS)("%s matches the pinned input in every year", (scenario) => {
    const result = getScenario(scenario)
    if (!result.ok) throw new Error(result.error)
    const expected = pinnedRows(scenario)
    expect(expected).toHaveLength(46)
    expect(result.series.years).toEqual(expected)
    expect(result.series.years[0].year).toBe(2005)
    expect(result.series.final.year).toBe(2050)
    expect(result.series.lastObservedYear).toBe(2023)
  })

  it.each(SCENARIOS)("%s gap equals max(0, emissions - goal) within one source unit", (scenario) => {
    for (const row of pinnedRows(scenario)) {
      const exact = Math.max(0, row.emissionsMilliT - row.goalMilliT)
      expect(Math.abs(row.gapMilliT - exact), String(row.year)).toBeLessThanOrEqual(1)
    }
  })

  it("keeps a zero gap when emissions fall below the goal", () => {
    const result = getScenario("bau")
    if (!result.ok) throw new Error(result.error)
    const y2009 = result.series.years.find((row) => row.year === 2009)
    expect(y2009?.emissionsMilliT).toBeLessThan(y2009?.goalMilliT ?? 0)
    expect(y2009?.gapMilliT).toBe(0)
  })

  it("the two scenarios share observed years and diverge after them", () => {
    const bau = getScenario("bau")
    const us = getScenario("us-aligned")
    if (!bau.ok || !us.ok) throw new Error("scenario failed validation")
    expect(us.series.years.filter((row) => row.observed)).toEqual(
      bau.series.years.filter((row) => row.observed),
    )
    expect(us.series.final.emissionsMilliT).toBeLessThan(bau.series.final.emissionsMilliT)
  })
})

describe("parseScenario", () => {
  const row = { year: 2005, observed: true, emissions_t: 10.5, goal_t: 8.25, gap_t: 2.25 }

  it("rejects a gap that differs from max(0, emissions - goal) by more than 0.001 t", () => {
    expect(() => parseScenario("bau", [{ ...row, gap_t: 2.252 }])).toThrow(/gap_t for 2005/)
    expect(() => parseScenario("bau", [{ ...row, gap_t: 2.251 }])).not.toThrow()
  })

  it("accepts every three-decimal value at the pinned magnitude", () => {
    const big = { ...row, emissions_t: 17000000.001, goal_t: 17000000, gap_t: 0.001 }
    expect(parseScenario("bau", [big]).years[0].emissionsMilliT).toBe(17_000_000_001)
  })

  it("rejects a positive gap when emissions are under the goal", () => {
    expect(() => parseScenario("bau", [{ ...row, goal_t: 11, gap_t: 0.5 }])).toThrow(/gap_t/)
  })

  it("rejects missing fields, extra precision, gaps in years and empty files", () => {
    expect(() => parseScenario("bau", [])).toThrow()
    expect(() => parseScenario("bau", [{ ...row, goal_t: undefined }])).toThrow(/goal_t/)
    expect(() => parseScenario("bau", [{ ...row, emissions_t: 10.5001 }])).toThrow(/decimals/)
    expect(() => parseScenario("bau", [{ ...row, emissions_t: -1 }])).toThrow(/emissions_t/)
    expect(() => parseScenario("bau", [row, { ...row, year: 2007 }])).toThrow(/consecutive/)
    expect(() =>
      parseScenario("bau", [{ ...row, observed: false }, { ...row, year: 2006 }]),
    ).toThrow(/follows a projection/)
  })
})

describe("formatMegatonnes", () => {
  it("rounds milli-tonnes half up to three decimals of a megatonne", () => {
    expect(formatMegatonnes(9_263_351_682)).toBe("9.263")
    expect(formatMegatonnes(6_022_648_207)).toBe("6.023")
    expect(formatMegatonnes(16_210_000_000)).toBe("16.210")
    expect(formatMegatonnes(499_999)).toBe("0.000")
    expect(formatMegatonnes(500_000)).toBe("0.001")
    expect(formatMegatonnes(0)).toBe("0.000")
  })
})

describe("chain isolation", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : []
    })
  }

  it("only the NYC feature imports scenario values", () => {
    const importers = sourceFiles(webSrc)
      .map((path) => relative(webSrc, path).replaceAll("\\", "/"))
      .filter((path) => !path.startsWith("lib/scenarios/") && !path.startsWith("features/nyc/"))
      .filter((path) => {
        const text = readFileSync(join(webSrc, path), "utf8")
        return text.includes("lib/scenarios") || text.includes("packages/params/scenarios")
      })
    expect(importers).toEqual([])
  })
})
