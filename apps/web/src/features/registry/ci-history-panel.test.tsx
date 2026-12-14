// @vitest-environment jsdom
import { StrictMode } from "react"
import { act, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders } from "@/test/render"

import { labelIndices } from "./ci-history-chart"
import { CiHistoryPanel } from "./ci-history-panel"
import { loaded, projectOf, ref, registrySnapshot, type QueryState } from "./test-fixtures"

const query = vi.hoisted(() => ({ current: null as unknown as QueryState }))
vi.mock("@/lib/chain/query", () => ({ useRegistrySnapshot: () => query.current }))

const spec = (ciBps: bigint, reward: bigint, buffer: bigint, block: number) => ({ ciBps, reward, buffer, block })

/** Issuance order by block: 1, 2 (zero score), 3 (revoked), 5. Project 4 is verified and waiting. */
function history() {
  return registrySnapshot([
    projectOf(5, spec(8000n, 2400n, 600n, 842)),
    projectOf(1, spec(7650n, 1000n, 200n, 801)),
    projectOf(2, spec(0n, 0n, 0n, 803)),
    projectOf(3, spec(7500n, 1500n, 500n, 805), {
      state: "REVOKED",
      revocation: { burned: 1500n, fromBuffer: 0n, reason: `0x${"ab".repeat(32)}`, ref: ref(850) },
    }),
    projectOf(4, null),
  ])
}

function renderPanel(searchParams = "?tab=ci-history&network=anvil") {
  return renderWithProviders(<CiHistoryPanel />, { searchParams })
}

const recordsTable = () => screen.getByRole("table", { name: "Issuance records" })
const bodyRows = () => within(recordsTable()).getAllByRole("row").slice(1)

beforeEach(() => {
  query.current = loaded(history())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CiHistoryPanel states", () => {
  it("says Deployment unavailable without a skeleton or numbers", () => {
    query.current = {
      ...query.current,
      target: { status: "unavailable", chainId: 31337, reason: "deployment", message: "Deployment unavailable" },
      data: undefined,
    }
    renderPanel()
    expect(screen.getByText("Deployment unavailable")).toBeInTheDocument()
    expect(screen.queryByLabelText("Loading CI history")).toBeNull()
    expect(screen.queryByRole("img")).toBeNull()
  })

  it("shows a busy skeleton with no numbers while loading", () => {
    query.current = { ...query.current, data: undefined, isFetching: true }
    renderPanel()
    expect(screen.getByLabelText("Loading CI history")).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByText(/\d/)).toBeNull()
  })

  it("offers Retry when the read failed, with no chart or table", () => {
    const refetch = vi.fn().mockResolvedValue(undefined)
    query.current = { ...query.current, data: undefined, error: new Error("fetch failed"), refetch }
    renderPanel()
    expect(screen.getByText("Could not load CI history")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()
    expect(screen.queryByRole("img")).toBeNull()
  })

  it("says there are no issuances yet", () => {
    query.current = loaded(registrySnapshot([projectOf(1, null)]))
    renderPanel()
    expect(screen.getByText("No issuances yet")).toBeInTheDocument()
    expect(screen.getByText("Credibility appears here once credits are issued.")).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()
  })
})

describe("CiHistoryPanel records", () => {
  it("summarizes the issuances and the latest score in chain order", () => {
    renderPanel()
    expect(screen.getByRole("heading", { name: "Credibility at issuance" })).toBeInTheDocument()
    expect(screen.getByText("4 issuances · Through block 900")).toBeInTheDocument()
    // Project 5 has the newest issuance block, so its score is the latest.
    expect(screen.getByText("Latest 8,000 bps · 80.00%")).toBeInTheDocument()
  })

  it("lists issuances newest first with an anchor id per project", () => {
    renderPanel()
    const rows = bodyRows()
    expect(rows.map((row) => row.id)).toEqual(["issuance-5", "issuance-3", "issuance-2", "issuance-1"])
    expect(within(rows[0]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "#5",
      "842",
      "8,000 bps",
      "80.00%",
      "2,400",
      "600",
      "ISSUED",
    ])
  })

  it("keeps a revoked project's score and marks it destructive", () => {
    renderPanel()
    const row = within(document.getElementById("issuance-3") as HTMLElement)
    expect(row.getByText("REVOKED")).toHaveAttribute("data-variant", "destructive")
    expect(row.getByText("7,500 bps")).toBeInTheDocument()
    expect(row.getByText("75.00%")).toBeInTheDocument()
  })

  it("shows an issued zero as zero", () => {
    renderPanel()
    const row = within(document.getElementById("issuance-2") as HTMLElement)
    expect(row.getByText("0 bps")).toBeInTheDocument()
    expect(row.getByText("0.00%")).toBeInTheDocument()
    expect(row.getAllByText("0")).toHaveLength(2)
    expect(row.queryByText("–")).toBeNull()
  })

  it("names a verified project as awaiting issuance instead of listing it", () => {
    renderPanel()
    expect(screen.getByText("Project #4 is verified and awaiting issuance. It has no issued score.")).toBeInTheDocument()
    expect(document.getElementById("issuance-4")).toBeNull()
    expect(within(recordsTable()).queryByText("–")).toBeNull()
  })

  it("links each row to its project and keeps the query", () => {
    renderPanel("?tab=ci-history&network=anvil&state=ISSUED")
    const href = within(recordsTable()).getByRole("link", { name: "#5" }).getAttribute("href") ?? ""
    expect(href).toContain("/projects/5")
    expect(href).toContain("network=anvil")
    expect(href).toContain("state=ISSUED")
    expect(href).toContain("tab=ci-history")
  })
})

describe("CiHistoryPanel chart", () => {
  it("draws one point per issuance in the table's order, reversed", () => {
    const { container } = renderPanel()
    const circles = [...container.querySelectorAll("svg circle")]
    const titles = circles.map((circle) => circle.querySelector("title")?.textContent)
    const rows = bodyRows()
      .map((row) => {
        const cells = within(row).getAllByRole("cell")
        return `${cells[0].textContent} · ${cells[2].textContent}`
      })
      .reverse()
    expect(titles).toEqual(["#1 · 7,650 bps", "#2 · 0 bps", "#3 · 7,500 bps", "#5 · 8,000 bps"])
    expect(titles).toEqual(rows)
    // Higher scores sit higher (smaller y); points run left to right in issuance order.
    const ys = circles.map((circle) => Number(circle.getAttribute("cy")))
    const xs = circles.map((circle) => Number(circle.getAttribute("cx")))
    expect(ys[3]).toBeLessThan(ys[0])
    expect(ys[0]).toBeLessThan(ys[2])
    expect(ys[2]).toBeLessThan(ys[1])
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
  })

  it("describes the chart and its reading order", () => {
    renderPanel()
    const chart = screen.getByRole("img", { name: "Credibility index at issuance for 4 projects, 0 to 100 percent" })
    expect(within(chart as unknown as HTMLElement).getAllByText(/^\d+%$/).map((node) => node.textContent)).toEqual(["0%", "25%", "50%", "75%", "100%"])
    expect(screen.getByText("Projects in issuance order. Revocation preserves the original score.")).toBeInTheDocument()
  })

  it("sizes the chart to the measured width", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          this.callback([{ contentRect: { width: 320 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
        }
        disconnect() {}
      },
    )
    renderPanel()
    expect(screen.getByRole("img")).toHaveAttribute("viewBox", "0 0 320 236")
  })
})

describe("labelIndices", () => {
  it("keeps the first and last label and spaces the rest at least 40px apart", () => {
    const xs = Array.from({ length: 30 }, (_, i) => 48 + i * 15)
    const kept = labelIndices(xs)
    expect(kept[0]).toBe(0)
    expect(kept.at(-1)).toBe(29)
    for (let i = 1; i < kept.length; i += 1) expect(xs[kept[i]] - xs[kept[i - 1]]).toBeGreaterThanOrEqual(40)
  })

  it("labels every point when there is room", () => {
    expect(labelIndices([48, 209, 371])).toEqual([0, 1, 2])
  })

  it("handles one point and none", () => {
    expect(labelIndices([100])).toEqual([0])
    expect(labelIndices([])).toEqual([])
  })
})

describe("CiHistoryPanel return from a project", () => {
  it("scrolls to the issuance row in the hash and drops the hash", async () => {
    const scrollIntoView = vi.fn()
    // jsdom has no scrollIntoView.
    HTMLElement.prototype.scrollIntoView = scrollIntoView
    window.location.hash = "#issuance-3"
    try {
      // Strict Mode runs the mount effect twice; the second run must still find the hash.
      renderWithProviders(<CiHistoryPanel />, {
        searchParams: "?tab=ci-history&network=anvil",
        wrap: (children) => <StrictMode>{children}</StrictMode>,
      })
      await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
      expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById("issuance-3"))
      expect(window.location.hash).toBe("")
    } finally {
      window.history.replaceState(null, "", "/")
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
    }
  })

  it("follows a hash replaced before the scroll to the row it now names", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
    const scrollIntoView = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>()
    HTMLElement.prototype.scrollIntoView = scrollIntoView
    window.location.hash = "#issuance-3"
    try {
      renderPanel()
      await act(async () => {
        window.location.hash = "#issuance-5"
        window.dispatchEvent(new HashChangeEvent("hashchange"))
      })
      await act(async () => vi.advanceTimersToNextFrame())
      expect(scrollIntoView).toHaveBeenCalledOnce()
      expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById("issuance-5"))
      expect(window.location.hash).toBe("")
    } finally {
      vi.useRealTimers()
      window.history.replaceState(null, "", "/")
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
    }
  })
})
