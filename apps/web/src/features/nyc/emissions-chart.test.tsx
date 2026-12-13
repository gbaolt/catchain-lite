// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  chartYearLabels,
  EmissionsChart,
  yAxisMaxMilliT,
} from "@/features/nyc/emissions-chart"
import { getScenario, SCENARIO_LABELS, type ScenarioSeries } from "@/lib/scenarios"

function bauSeries(): ScenarioSeries {
  const result = getScenario("bau")
  if (!result.ok) throw new Error(result.error)
  return result.series
}

function texts(svg: Element): string[] {
  return Array.from(svg.querySelectorAll("text"), (node) => node.textContent ?? "")
}

describe("chartYearLabels", () => {
  it("keeps anchors and adds multiples of 5 at least 7 years from every label", () => {
    expect(chartYearLabels(2005, 2023, 2050)).toEqual([2005, 2015, 2023, 2030, 2040, 2050])
  })

  it("applies the same rule to another range", () => {
    // 2015 is 5 from 2010 and 3 from 2012; 2020 is 8 from 2012 and 10 from 2030;
    // 2025 is 5 from 2030.
    expect(chartYearLabels(2010, 2012, 2030)).toEqual([2010, 2012, 2020, 2030])
  })

  it("does not repeat an anchor that coincides with another", () => {
    expect(chartYearLabels(2005, 2005, 2008)).toEqual([2005, 2008])
  })
})

describe("yAxisMaxMilliT", () => {
  it("rounds up to the next multiple of 2 Mt", () => {
    expect(yAxisMaxMilliT(16_410_000_000)).toBe(18_000_000_000)
    expect(yAxisMaxMilliT(16_000_000_001)).toBe(18_000_000_000)
  })

  it("keeps an exact multiple of 2 Mt", () => {
    expect(yAxisMaxMilliT(16_000_000_000)).toBe(16_000_000_000)
  })
})

describe("EmissionsChart", () => {
  it("draws the desktop geometry with token colors and year labels", () => {
    const series = bauSeries()
    const { container } = render(<EmissionsChart series={series} width={1360} height={290} />)
    const svg = screen.getByRole("img")

    expect(svg).toHaveAttribute("viewBox", "0 0 1360 290")
    expect(svg).toHaveAccessibleName(
      `New York City emissions and goal in millions of tonnes, ${SCENARIO_LABELS.bau}, 2005–2050`,
    )
    expect(texts(svg)).toEqual(["0", "4.5", "9", "13.5", "18", "2005", "2015", "2023", "2030", "2040", "2050"])

    const polylines = container.querySelectorAll("polyline")
    expect(polylines).toHaveLength(2)
    const [goal, emissions] = Array.from(polylines)
    expect(goal).toHaveAttribute("stroke", "var(--chart-2)")
    expect(goal).toHaveAttribute("stroke-dasharray", "6 5")
    expect(emissions).toHaveAttribute("stroke", "var(--chart-3)")
    expect(emissions).toHaveAttribute("stroke-width", "2.4")
    const emissionPoints = (emissions.getAttribute("points") ?? "").split(" ")
    expect(emissionPoints).toHaveLength(series.years.length)
    expect(emissionPoints[0].startsWith("48,")).toBe(true)
    expect(emissionPoints[emissionPoints.length - 1].startsWith("1340,")).toBe(true)

    const shade = container.querySelector("rect")
    expect(shade).toHaveAttribute("fill", "var(--muted)")
    expect(shade).toHaveAttribute("x", "564.8")
    expect(shade).toHaveAttribute("y", "20")
    expect(shade).toHaveAttribute("height", "236")

    const marker = container.querySelector('line[stroke-dasharray="3 4"]')
    expect(marker).toHaveAttribute("stroke", "var(--muted-foreground)")
    expect(marker).toHaveAttribute("x1", "564.8")
  })

  it("draws the mobile geometry", () => {
    const { container } = render(<EmissionsChart series={bauSeries()} width={358} height={236} />)
    const svg = screen.getByRole("img")

    expect(svg).toHaveAttribute("viewBox", "0 0 358 236")
    const labelRow = Array.from(svg.querySelectorAll("text")).filter(
      (node) => node.getAttribute("y") === "224",
    )
    expect(labelRow.map((node) => node.textContent)).toEqual([
      "2005",
      "2015",
      "2023",
      "2030",
      "2040",
      "2050",
    ])
    const shade = container.querySelector("rect")
    expect(shade).toHaveAttribute("x", "156.8")
    expect(shade).toHaveAttribute("height", "182")
  })

  it("labels the chart with the scenario that is drawn", () => {
    const result = getScenario("us-aligned")
    if (!result.ok) throw new Error(result.error)
    render(<EmissionsChart series={result.series} width={1360} height={290} />)
    expect(screen.getByRole("img", { name: /US-aligned/ })).toBeInTheDocument()
  })
})
