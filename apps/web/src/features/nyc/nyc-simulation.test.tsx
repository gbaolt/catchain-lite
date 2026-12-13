// @vitest-environment jsdom
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UrlUpdateEvent } from "nuqs/adapters/testing"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NycSimulation } from "@/features/nyc/nyc-simulation"
import { formatMegatonnes, getScenario, type ScenarioSeries } from "@/lib/scenarios"
import type { Scenario } from "@/lib/url-state"
import { renderWithProviders } from "@/test/render"

vi.mock("@/lib/scenarios", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/scenarios")>()
  return { ...actual, getScenario: vi.fn(actual.getScenario) }
})

beforeEach(async () => {
  const actual = await vi.importActual<typeof import("@/lib/scenarios")>("@/lib/scenarios")
  vi.mocked(getScenario).mockImplementation(actual.getScenario)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function seriesOf(scenario: Scenario): ScenarioSeries {
  const result = getScenario(scenario)
  if (!result.ok) throw new Error(result.error)
  return result.series
}

function finalNumber(label: string): string | null | undefined {
  return screen.getByText(label).nextElementSibling?.textContent
}

function bodyRows(): HTMLElement[] {
  const table = screen.getByRole("table", { name: "Annual gap" })
  return within(table).getAllByRole("row").slice(1)
}

function rowOf(year: number): HTMLElement {
  const row = bodyRows().find((candidate) => within(candidate).getAllByRole("cell")[0].textContent === String(year))
  if (!row) throw new Error(`no row for ${year}`)
  return row
}

function cellTexts(row: HTMLElement): (string | null)[] {
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent)
}

describe("NycSimulation", () => {
  it("defaults to business as usual with the final year numbers", () => {
    renderWithProviders(<NycSimulation />)

    expect(screen.getByRole("heading", { name: "New York City emissions" })).toBeInTheDocument()
    expect(screen.getByText("Simulation · Million tonnes of CO₂e (MtCO₂e)")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Business as usual", pressed: true })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "US-aligned", pressed: false })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Scenario" })).toBeInTheDocument()

    expect(finalNumber("2050 emissions")).toBe("9.263")
    expect(finalNumber("2050 goal")).toBe("3.241")
    expect(finalNumber("2050 gap")).toBe("6.023")
    const final = seriesOf("bau").final
    expect(finalNumber("2050 emissions")).toBe(formatMegatonnes(final.emissionsMilliT))

    expect(screen.getByText("Shaded area · Projections after 2023")).toBeInTheDocument()
    expect(
      screen.getByText(
        "The gap is the amount above the annual goal, with a minimum of zero. Values are rounded independently.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("Every year · MtCO₂e")).toBeInTheDocument()
  })

  it("renders both chart sizes beside a table row for every year", () => {
    renderWithProviders(<NycSimulation />)

    const charts = screen.getAllByRole("img", { name: /^New York City emissions and goal/ })
    expect(charts.map((chart) => chart.getAttribute("viewBox"))).toEqual(["0 0 1360 290", "0 0 358 236"])
    expect(charts[0].closest("figure")).toBe(charts[1].closest("figure"))

    expect(bodyRows()).toHaveLength(46)
    expect(cellTexts(rowOf(2009))).toEqual([
      "2009",
      "Observed",
      expect.any(String),
      expect.any(String),
      "0.000",
    ])
    expect(within(rowOf(2023)).getByText("Observed")).toBeInTheDocument()
    expect(within(rowOf(2024)).getByText("Projected")).toBeInTheDocument()
    const last = seriesOf("bau").final
    expect(cellTexts(rowOf(2050)).slice(2)).toEqual([
      formatMegatonnes(last.emissionsMilliT),
      formatMegatonnes(last.goalMilliT),
      formatMegatonnes(last.gapMilliT),
    ])
  })

  it("pushes the US-aligned scenario to the URL and shows its numbers", async () => {
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>()
    const user = userEvent.setup()
    renderWithProviders(<NycSimulation />, { onUrlUpdate })

    await user.click(screen.getByRole("button", { name: "US-aligned" }))

    const last = onUrlUpdate.mock.calls.at(-1)?.[0]
    expect(last?.queryString).toBe("?scenario=us-aligned")
    expect(last?.options.history).toBe("push")

    const final = seriesOf("us-aligned").final
    expect(await screen.findByRole("button", { name: "US-aligned", pressed: true })).toBeInTheDocument()
    expect(finalNumber("2050 emissions")).toBe(formatMegatonnes(final.emissionsMilliT))
    expect(finalNumber("2050 goal")).toBe(formatMegatonnes(final.goalMilliT))
    expect(finalNumber("2050 gap")).toBe(formatMegatonnes(final.gapMilliT))
    expect(screen.getAllByRole("img")[0]).toHaveAccessibleName(/US-aligned/)
  })

  it("keeps one scenario selected when the pressed one is clicked again", async () => {
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>()
    const user = userEvent.setup()
    renderWithProviders(<NycSimulation />, { onUrlUpdate })

    await user.click(screen.getByRole("button", { name: "Business as usual" }))

    expect(onUrlUpdate).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Business as usual", pressed: true })).toBeInTheDocument()
  })

  it("reads the scenario from the URL and falls back to business as usual", () => {
    const { unmount } = renderWithProviders(<NycSimulation />, { searchParams: "?scenario=us-aligned" })
    expect(screen.getByRole("button", { name: "US-aligned", pressed: true })).toBeInTheDocument()
    unmount()

    renderWithProviders(<NycSimulation />, { searchParams: "?scenario=us_aligned" })
    expect(screen.getByRole("button", { name: "Business as usual", pressed: true })).toBeInTheDocument()
    expect(finalNumber("2050 emissions")).toBe("9.263")
  })

  it("renders fully when the RPC is unavailable and never calls the network", () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("RPC unavailable"))
    vi.stubGlobal("fetch", fetchMock)

    renderWithProviders(<NycSimulation />, { searchParams: "?network=sepolia&scenario=bau" })

    expect(finalNumber("2050 gap")).toBe("6.023")
    expect(bodyRows()).toHaveLength(46)
    expect(screen.getAllByRole("img")).toHaveLength(2)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("shows an empty state, no numbers and the toggle when the scenario fails validation", () => {
    vi.mocked(getScenario).mockReturnValue({ ok: false, scenario: "bau", error: "bad pinned file" })

    renderWithProviders(<NycSimulation />)

    expect(screen.getByText("Scenario data unavailable")).toBeInTheDocument()
    expect(screen.getByText("The pinned Business as usual scenario failed validation.")).toBeInTheDocument()
    expect(screen.queryByText("2050 gap")).not.toBeInTheDocument()
    expect(screen.queryByText("2050 emissions")).not.toBeInTheDocument()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.queryByRole("img", { name: /^New York City emissions and goal/ })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "US-aligned" })).toBeInTheDocument()
  })
})
