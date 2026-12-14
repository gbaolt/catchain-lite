// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UrlUpdateEvent } from "nuqs/adapters/testing"
import { beforeEach, describe, expect, it, vi } from "vitest"

import Page from "@/app/page"
import { SiteHeader } from "@/components/site-header"
import { renderWithProviders } from "@/test/render"

import { DashboardTabsFallback } from "./dashboard-tabs"
import { loaded, projectOf, registrySnapshot, type QueryState } from "./test-fixtures"

const query = vi.hoisted(() => ({ current: null as unknown as QueryState, calls: 0 }))
vi.mock("@/lib/chain/query", () => ({
  useRegistrySnapshot: () => {
    query.calls += 1
    return query.current
  },
}))

const unavailable = (): QueryState => ({
  target: { status: "unavailable", chainId: 31337, reason: "deployment", message: "Deployment unavailable" },
  data: undefined,
  error: null,
  isFetching: false,
  refetch: async () => undefined,
})

beforeEach(() => {
  query.calls = 0
  query.current = loaded(registrySnapshot([projectOf(1, { ciBps: 8000n, reward: 400n, buffer: 100n })], 842n))
})

describe("dashboard host", () => {
  it("shows the registry tab by default with the head block", () => {
    renderWithProviders(<Page />, { searchParams: "?network=anvil" })
    expect(screen.getByRole("heading", { level: 1, name: "Credit registry" })).toBeInTheDocument()
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Registry", "CI history", "NYC simulation"])
    expect(screen.getByRole("tab", { name: "Registry" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByText("Through block 842")).toBeInTheDocument()
    expect(screen.getByText("Gross issued")).toBeInTheDocument()
    expect(screen.queryByText("Simulation")).toBeNull()
  })

  it("hides the head block while there is no snapshot", () => {
    query.current = unavailable()
    renderWithProviders(<Page />, { searchParams: "?network=anvil" })
    expect(screen.getByText("Deployment unavailable")).toBeInTheDocument()
    expect(screen.queryByText(/Through block/)).toBeNull()
  })

  it("mounts only the CI history panel on its tab", () => {
    renderWithProviders(<Page />, { searchParams: "?tab=ci-history&network=anvil" })
    expect(screen.getByRole("tab", { name: "CI history" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("heading", { name: "Credibility at issuance" })).toBeInTheDocument()
    expect(screen.queryByText("Gross issued")).toBeNull()
    expect(screen.getAllByText(/Through block 842/).length).toBeGreaterThan(0)
  })

  it("pushes the tab to the URL and resets scroll when a tab is chosen", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {})
    try {
      const updates: UrlUpdateEvent[] = []
      renderWithProviders(<Page />, { searchParams: "?network=anvil", onUrlUpdate: (event) => updates.push(event) })
      await userEvent.setup().click(screen.getByRole("tab", { name: "CI history" }))
      expect(updates.at(-1)?.searchParams.get("tab")).toBe("ci-history")
      expect(updates.at(-1)?.options.history).toBe("push")
      expect(scrollTo).toHaveBeenCalledTimes(1)
      expect(scrollTo).toHaveBeenCalledWith(0, 0)
      expect(screen.getByRole("heading", { name: "Credibility at issuance" })).toBeInTheDocument()
      expect(screen.queryByText("Gross issued")).toBeNull()
    } finally {
      scrollTo.mockRestore()
    }
  })

  it("renders the header and a sticky tab bar at the top of the scroll container", () => {
    renderWithProviders(
      <>
        <SiteHeader />
        <Page />
      </>,
      { searchParams: "?network=anvil" },
    )
    expect(screen.getByRole("banner")).toHaveClass("shrink-0")
    expect(screen.getByRole("tablist").parentElement).toHaveClass("sticky", "top-0")
  })

  it("runs the NYC tab without reading the registry", () => {
    query.current = unavailable()
    renderWithProviders(<Page />, { searchParams: "?tab=nyc" })
    expect(screen.getByRole("heading", { name: "New York City emissions" })).toBeInTheDocument()
    expect(screen.getByText("Simulation")).toHaveAttribute("data-variant", "secondary")
    expect(screen.getByRole("tab", { name: "NYC simulation" })).toHaveAttribute("aria-selected", "true")
    expect(screen.queryByText("Deployment unavailable")).toBeNull()
    expect(screen.queryByText(/Through block/)).toBeNull()
    expect(query.calls).toBe(0)
  })
})

// The fallback must not need the URL: it renders where the URL is not yet readable.
describe("dashboard fallback", () => {
  it("renders the three labels with Registry selected, without a URL adapter", () => {
    render(<DashboardTabsFallback />)
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Registry", "CI history", "NYC simulation"])
    expect(screen.getByRole("tab", { name: "Registry" })).toHaveAttribute("aria-selected", "true")
  })
})
