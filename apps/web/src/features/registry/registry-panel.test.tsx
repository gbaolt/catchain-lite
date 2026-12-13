// @vitest-environment jsdom
import { useState } from "react"
import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UrlUpdateEvent } from "nuqs/adapters/testing"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SnapshotError } from "@/lib/chain"
import { formatQuantity } from "@/lib/format"
import { renderWithProviders } from "@/test/render"

import { RegistryPanel } from "./registry-panel"
import { loaded, projectOf, ref, registrySnapshot, type QueryState } from "./test-fixtures"

const query = vi.hoisted(() => ({ current: null as unknown as QueryState }))
vi.mock("@/lib/chain/query", () => ({ useRegistrySnapshot: () => query.current }))

const spec = (ciBps: bigint, reward: bigint, buffer: bigint, block?: number) => ({ ciBps, reward, buffer, block })

/** Twelve projects: 1 to 10 issued, 11 revoked after issuance, 12 verified and awaiting. */
function twelve() {
  return registrySnapshot([
    ...Array.from({ length: 10 }, (_, i) => projectOf(i + 1, spec(BigInt(7000 + i * 100), BigInt(100 * (i + 1)), 50n))),
    projectOf(11, spec(7500n, 300n, 100n), {
      state: "REVOKED",
      revocation: { burned: 300n, fromBuffer: 0n, reason: `0x${"ab".repeat(32)}`, ref: ref(890) },
    }),
    projectOf(12, null),
  ])
}

function renderPanel(searchParams = "?network=anvil", onUrlUpdate?: (event: UrlUpdateEvent) => void) {
  return renderWithProviders(<RegistryPanel />, { searchParams, onUrlUpdate })
}

const table = () => screen.getByRole("table", { name: "Projects" })
const rowOf = (id: number) => within(table()).getByRole("link", { name: `#${id}` }).closest("tr") as HTMLElement
const tableIds = () =>
  within(table())
    .getAllByRole("link")
    .map((link) => link.textContent)
const metricTexts = () =>
  ["Gross issued", "Reward issued", "Buffer issued", "Retired"].map((label) => screen.getByText(label).parentElement?.textContent)

async function pickOption(user: ReturnType<typeof userEvent.setup>, select: string, option: string) {
  await user.click(screen.getByRole("combobox", { name: select }))
  await user.click(await screen.findByRole("option", { name: option }))
}

/** A stand-in for the md breakpoint query; jsdom has no matchMedia. */
function mockViewport(desktop: boolean) {
  const listeners = new Set<() => void>()
  const media = {
    matches: desktop,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }
  vi.stubGlobal("matchMedia", vi.fn(() => media))
  return {
    async resize(nextDesktop: boolean) {
      media.matches = nextDesktop
      await act(async () => listeners.forEach((listener) => listener()))
    },
  }
}

const footer = (text: string) => screen.getByText(text)

beforeEach(() => {
  query.current = loaded(twelve())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("RegistryPanel states", () => {
  it("says Deployment unavailable without a skeleton or metrics", () => {
    query.current = {
      ...query.current,
      target: { status: "unavailable", chainId: 31337, reason: "deployment", message: "Deployment unavailable" },
      data: undefined,
    }
    renderPanel()
    expect(screen.getByText("Deployment unavailable")).toBeInTheDocument()
    expect(screen.getByText("There is no registry address for Anvil.")).toBeInTheDocument()
    expect(screen.queryByLabelText("Loading registry")).toBeNull()
    expect(screen.queryByText("Gross issued")).toBeNull()
  })

  it("names the missing RPC endpoint when the network is unavailable", () => {
    query.current = {
      ...query.current,
      target: { status: "unavailable", chainId: 31337, reason: "rpc", message: "Network unavailable" },
      data: undefined,
    }
    renderPanel()
    expect(screen.getByText("Network unavailable")).toBeInTheDocument()
    expect(screen.getByText("No RPC endpoint is configured for Anvil.")).toBeInTheDocument()
  })

  it("shows a busy skeleton with no numbers while the first snapshot loads", () => {
    query.current = { ...query.current, data: undefined, isFetching: true }
    renderPanel()
    expect(screen.getByLabelText("Loading registry")).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByText(/\d/)).toBeNull()
    expect(screen.queryByText("Gross issued")).toBeNull()
  })

  it("explains an incomplete block range", () => {
    query.current = { ...query.current, data: undefined, error: new SnapshotError("incomplete", "gap") }
    renderPanel()
    expect(screen.getByText("Could not load registry")).toBeInTheDocument()
    expect(screen.getByText("The network did not return a complete block range.")).toBeInTheDocument()
  })

  it("shows no metric while the read failed, and Retry restores the filtered list", async () => {
    const refetch = vi.fn().mockResolvedValue(undefined)
    query.current = { ...query.current, data: undefined, error: new Error("fetch failed"), refetch }
    function Harness() {
      const [, setTick] = useState(0)
      return (
        <>
          <button onClick={() => setTick((n) => n + 1)}>reload</button>
          <RegistryPanel />
        </>
      )
    }
    const user = userEvent.setup()
    renderWithProviders(<Harness />, { searchParams: "?network=anvil&q=1&state=ISSUED" })

    expect(screen.getByText("Could not load registry")).toBeInTheDocument()
    expect(screen.getByText("The Anvil RPC request failed.")).toBeInTheDocument()
    expect(screen.queryByText(/tCO₂e/)).toBeNull()
    expect(screen.queryByText(/^\d/)).toBeNull()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(refetch).toHaveBeenCalledOnce()

    query.current = loaded(twelve())
    await user.click(screen.getByRole("button", { name: "reload" }))

    expect(screen.getByRole("textbox", { name: "Find project ID" })).toHaveValue("1")
    expect(screen.getByRole("combobox", { name: "Filter by state" })).toHaveTextContent("ISSUED")
    // ISSUED ids starting with 1: 1 and 10. Project 11 is REVOKED and 12 is verified.
    expect(tableIds()).toEqual(["#1", "#10"])
    expect(screen.getByText("Projects").nextElementSibling).toHaveTextContent("2")
  })
  it("keeps the last snapshot after a failed poll, says so and offers Retry", async () => {
    const refetch = vi.fn().mockResolvedValue(undefined)
    query.current = { ...query.current, error: new Error("fetch failed"), refetch }
    const user = userEvent.setup()
    renderPanel()

    expect(screen.getByText("Could not refresh")).toBeInTheDocument()
    expect(screen.getByText("Showing records through block 900. The latest Anvil RPC request failed.")).toBeInTheDocument()
    expect(screen.getByText("Gross issued")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(refetch).toHaveBeenCalledOnce()
  })
})

describe("RegistryPanel totals", () => {
  it("shows the snapshot totals with their counts", () => {
    renderPanel()
    const { totals, eventCounts } = query.current.data!
    expect(eventCounts.CreditsIssued).toBe(11)
    expect(metricTexts()).toEqual([
      `Gross issued${formatQuantity(totals.gross)}tCO₂e11 issuances`,
      `Reward issued${formatQuantity(totals.reward)}tCO₂eTradeable`,
      `Buffer issued${formatQuantity(totals.buffer)}tCO₂eLocked`,
      `Retired${formatQuantity(totals.retired)}tCO₂e0 retirements`,
    ])
  })

  it("keeps every total when a search, a state filter and page 2 change the rows", async () => {
    const user = userEvent.setup()
    renderPanel()
    const before = metricTexts()
    expect(before.every((text) => text !== undefined && /\d/.test(text))).toBe(true)

    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(screen.getByText("6 to 10 of 12 projects")).toBeInTheDocument()
    expect(metricTexts()).toEqual(before)

    await user.type(screen.getByRole("textbox", { name: "Find project ID" }), "1")
    expect(tableIds()).toEqual(["#1", "#10", "#11", "#12"])
    expect(metricTexts()).toEqual(before)

    await pickOption(user, "Filter by state", "ISSUED")
    expect(tableIds()).toEqual(["#1", "#10"])
    expect(metricTexts()).toEqual(before)
  })

  it("reconciles counts, revocations and the outstanding balance", () => {
    renderPanel()
    const { totals } = query.current.data!
    const section = screen.getByRole("region", { name: "Reconciliation · Block 900" })
    expect(within(section).getByText("12 registrations, 11 issuances, 0 certifications, 0 retirements, 1 revocation")).toBeInTheDocument()
    expect(within(section).getByText("Revoked · Reward burned").nextSibling).toHaveTextContent("300 tCO₂e")
    expect(within(section).getByText("Revoked · Locked buffer burned").nextSibling).toHaveTextContent("0 tCO₂e")
    expect(within(section).getByText("Outstanding after retirements and revocations").nextSibling).toHaveTextContent(
      `${formatQuantity(totals.gross - totals.revoked)} tCO₂e`,
    )
  })
})

describe("RegistryPanel rows", () => {
  it("links each row to its project and keeps the query", () => {
    query.current = loaded(registrySnapshot([projectOf(9, spec(8000n, 2400n, 600n))]))
    renderPanel("?network=anvil&state=ISSUED")
    const links = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.includes("/projects/9"))
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      const href = link.getAttribute("href") ?? ""
      expect(href).toContain("/projects/9")
      expect(href).toContain("network=anvil")
      expect(href).toContain("state=ISSUED")
      expect(href).not.toContain("project=")
    }
  })

  it("opens a project from anywhere on its row, but not from the copy button", async () => {
    const user = userEvent.setup()
    renderPanel()
    const link = within(rowOf(3)).getByRole("link", { name: "#3" })
    const opened = vi.fn((event: Event) => event.preventDefault())
    link.addEventListener("click", opened)

    await user.click(within(rowOf(3)).getByText("2026"))
    expect(opened).toHaveBeenCalledOnce()
    await user.click(within(rowOf(3)).getByRole("button", { name: "Copy entity address" }))
    expect(opened).toHaveBeenCalledOnce()
  })

  it("tags the registry entry with the opened row, so browser Back returns to it at any width", async () => {
    const user = userEvent.setup()
    renderPanel("?network=anvil&page=2")
    window.history.replaceState(null, "", "/?network=anvil&page=2")
    const link = within(rowOf(7)).getByRole("link", { name: "#7" })
    link.addEventListener("click", (event) => event.preventDefault())
    try {
      await user.click(link)
      expect(window.location.search).toBe("?network=anvil&page=2")
      expect(window.location.hash).toBe("#project-7")
    } finally {
      window.history.replaceState(null, "", "/")
    }
  })

  it("leaves the registry entry alone when a modified click opens a new tab", async () => {
    const user = userEvent.setup()
    renderPanel()
    const link = within(rowOf(3)).getByRole("link", { name: "#3" })
    link.addEventListener("click", (event) => event.preventDefault())
    await user.keyboard("{Control>}")
    await user.click(link)
    await user.keyboard("{/Control}")
    expect(window.location.hash).toBe("")
  })

  it("opens a project in a new tab on a modified click anywhere on its row", async () => {
    const user = userEvent.setup()
    const open = vi.fn()
    vi.stubGlobal("open", open)
    renderPanel()
    const link = within(rowOf(3)).getByRole("link", { name: "#3" })
    const opened = vi.fn((event: Event) => event.preventDefault())
    link.addEventListener("click", opened)

    await user.keyboard("{Control>}")
    await user.click(within(rowOf(3)).getByText("2026"))
    await user.keyboard("{/Control}")
    expect(open).toHaveBeenCalledWith((link as HTMLAnchorElement).href, "_blank", "noopener")
    expect(opened).not.toHaveBeenCalled()
  })

  it("shows the issued score, credits and state of a project", () => {
    renderPanel()
    const cells = within(rowOf(3)).getAllByRole("cell")
    expect(cells.map((cell) => cell.textContent)).toEqual(["#3", expect.stringMatching(/^0x/), "2026", "ISSUED", "7,200 bps 72.00%", "300", "50", ""])
  })

  it("marks a revoked project destructive and keeps its score", () => {
    renderPanel("?network=anvil&state=REVOKED")
    expect(within(rowOf(11)).getByText("REVOKED")).toHaveAttribute("data-variant", "destructive")
    expect(within(rowOf(11)).getByText("7,500 bps")).toBeInTheDocument()
  })

  it("shows an issued zero as zero and a verified project as awaiting issuance", () => {
    query.current = loaded(registrySnapshot([projectOf(1, spec(0n, 0n, 0n)), projectOf(2, null), projectOf(3, null, { state: "REGISTERED" })]))
    renderPanel()

    const zero = within(rowOf(1))
    expect(zero.getByText("0 bps")).toBeInTheDocument()
    expect(zero.getByText("0.00%")).toBeInTheDocument()
    expect(zero.getAllByText("0")).toHaveLength(2)
    expect(zero.queryByText("–")).toBeNull()

    const awaiting = within(rowOf(2))
    expect(awaiting.getByText("Awaiting issuance")).toBeInTheDocument()
    expect(awaiting.getAllByText("–")).toHaveLength(2)
    expect(awaiting.getAllByText("not issued")).toHaveLength(2)
    expect(awaiting.queryByText("0")).toBeNull()

    expect(within(rowOf(3)).getByText("Not issued")).toBeInTheDocument()
    expect(screen.getByText("1 issuance carried no credits, so there is no reward and buffer split.")).toBeInTheDocument()
    expect(screen.queryByText("No credits issued yet.")).toBeNull()
  })

  it("renders the same fields in the stacked layout", () => {
    renderPanel()
    const card = screen.getByRole("link", { name: "Project #3" }).closest("li") as HTMLElement
    expect(within(card).getByText("ISSUED")).toBeInTheDocument()
    expect(within(card).getByText("7,200 bps")).toBeInTheDocument()
    expect(within(card).getByText("Reward").nextElementSibling).toHaveTextContent("300 tCO₂e")
    expect(within(card).getByText("Buffer (locked)").nextElementSibling).toHaveTextContent("50 tCO₂e")
  })

  it("orders rows by the sort in the URL", () => {
    renderPanel("?network=anvil&sort=score-asc")
    // Scores 7000 (1) to 7900 (10), 7500 (11); project 12 has no score and goes last.
    expect(tableIds().slice(0, 4)).toEqual(["#1", "#2", "#3", "#4"])
    expect(screen.getByRole("combobox", { name: "Sort projects" })).toHaveTextContent("Score low to high")
  })
})

describe("RegistryPanel pagination", () => {
  it("shows five rows per page on desktop and keeps the page in the URL", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil", (event) => updates.push(event))
    expect(footer("1 to 5 of 12 projects")).toBeInTheDocument()
    expect(tableIds()).toEqual(["#1", "#2", "#3", "#4", "#5"])
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(footer("6 to 10 of 12 projects")).toBeInTheDocument()
    expect(updates.at(-1)?.searchParams.get("page")).toBe("2")
    expect(updates.at(-1)?.options.history).toBe("push")

    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(footer("11 to 12 of 12 projects")).toBeInTheDocument()
    expect(tableIds()).toEqual(["#11", "#12"])
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Previous" }))
    await user.click(screen.getByRole("button", { name: "Previous" }))
    expect(footer("1 to 5 of 12 projects")).toBeInTheDocument()
    expect(updates.at(-1)?.searchParams.has("page")).toBe(false)
  })

  it("shows three rows per page below the md breakpoint", async () => {
    mockViewport(false)
    const user = userEvent.setup()
    renderPanel()
    expect(footer("1 to 3 of 12 projects")).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /^Project #/ }).map((link) => link.textContent)).toEqual([
      "Project #1",
      "Project #2",
      "Project #3",
    ])
    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(footer("4 to 6 of 12 projects")).toBeInTheDocument()
  })

  it("opens on the page in the URL, so Back and a shared link return to it", () => {
    renderPanel("?network=anvil&page=2")
    expect(footer("6 to 10 of 12 projects")).toBeInTheDocument()
    expect(tableIds()).toEqual(["#6", "#7", "#8", "#9", "#10"])
  })

  it("keeps the page, filters and sort in every project link", () => {
    renderPanel("?network=anvil&sort=id-desc&state=ISSUED&page=2")
    const href = within(rowOf(5)).getByRole("link", { name: "#5" }).getAttribute("href") ?? ""
    const params = new URL(href, "http://x").searchParams
    expect(params.get("page")).toBe("2")
    expect(params.get("sort")).toBe("id-desc")
    expect(params.get("state")).toBe("ISSUED")
    expect(params.get("network")).toBe("anvil")
  })

  it.each(["0", "-2", "1.5", "two", ""])("reads page=%s as page 1", (page) => {
    renderPanel(`?network=anvil&page=${page}`)
    expect(footer("1 to 5 of 12 projects")).toBeInTheDocument()
  })

  it("shows the last page for a page past the end, and steps back from there", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil&page=9", (event) => updates.push(event))
    expect(footer("11 to 12 of 12 projects")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Previous" }))
    expect(footer("6 to 10 of 12 projects")).toBeInTheDocument()
    expect(updates.at(-1)?.searchParams.get("page")).toBe("2")
  })

  it("returns to page 1 when the state filter changes", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil&page=3", (event) => updates.push(event))
    expect(footer("11 to 12 of 12 projects")).toBeInTheDocument()

    await pickOption(user, "Filter by state", "ISSUED")
    expect(footer("1 to 5 of 10 projects")).toBeInTheDocument()
    expect(tableIds()[0]).toBe("#1")
    expect(updates.at(-1)?.searchParams.has("page")).toBe(false)
  })

  it("returns to page 1 when the sort changes", async () => {
    const user = userEvent.setup()
    renderPanel("?network=anvil&page=2")
    await pickOption(user, "Sort projects", "ID descending")
    expect(footer("1 to 5 of 12 projects")).toBeInTheDocument()
    expect(tableIds()[0]).toBe("#12")
  })

  it("returns to page 1 when the search changes, replacing the history entry", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil&page=2", (event) => updates.push(event))
    await user.type(screen.getByRole("textbox", { name: "Find project ID" }), "1")
    expect(tableIds()).toEqual(["#1", "#10", "#11", "#12"])
    expect(updates.at(-1)?.searchParams.has("page")).toBe(false)
    expect(updates.at(-1)?.options.history).toBe("replace")
  })

  it("keeps the first visible row when the viewport crosses the breakpoint", async () => {
    const viewport = mockViewport(true)
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil&page=3", (event) => updates.push(event))
    expect(footer("11 to 12 of 12 projects")).toBeInTheDocument()

    // Row 11 was first; with three rows per page it sits on page 4 (rows 10 to 12).
    await viewport.resize(false)
    expect(footer("10 to 12 of 12 projects")).toBeInTheDocument()
    // nuqs writes the URL after its update throttle.
    await vi.waitFor(() => expect(updates.at(-1)?.searchParams.get("page")).toBe("4"))
    expect(updates.at(-1)?.options.history).toBe("replace")

    // Row 10 was first; with five rows per page it sits on page 2 (rows 6 to 10).
    await viewport.resize(true)
    expect(footer("6 to 10 of 12 projects")).toBeInTheDocument()
    await vi.waitFor(() => expect(updates.at(-1)?.searchParams.get("page")).toBe("2"))
  })

  it("scrolls the kept row back on screen when the taller cards push it below the fold", async () => {
    const viewport = mockViewport(true)
    const scrollIntoView = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>()
    HTMLElement.prototype.scrollIntoView = scrollIntoView
    // Every card sits below the viewport; table rows are hidden at phone width.
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return { length: this.tagName === "LI" ? 1 : 0 } as DOMRectList
    })
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ top: window.innerHeight + 10, bottom: window.innerHeight + 180 }) as DOMRect,
    )
    try {
      renderPanel("?network=anvil&page=2")
      await viewport.resize(false)
      // Row 6 was first; with three rows per page it is the last row of page 2.
      expect(footer("4 to 6 of 12 projects")).toBeInTheDocument()
      await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
      expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole("link", { name: "Project #6" }).closest("li"))
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    } finally {
      vi.restoreAllMocks()
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
    }
  })

  describe("returning to the project in the hash", () => {
    let scrollIntoView: ReturnType<typeof vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>>

    beforeEach(() => {
      scrollIntoView = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>()
      // jsdom has no scrollIntoView and lays nothing out; treat the copy in the open layout as on screen.
      HTMLElement.prototype.scrollIntoView = scrollIntoView
    })

    afterEach(() => {
      window.history.replaceState(null, "", "/")
      vi.restoreAllMocks()
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
    })

    function onScreen(tagName: "TR" | "LI") {
      vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
        return { length: this.tagName === tagName ? 1 : 0 } as DOMRectList
      })
    }

    it("scrolls to the row and drops the hash", async () => {
      onScreen("TR")
      window.location.hash = "#project-7"
      renderPanel("?network=anvil&page=2")
      await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
      expect(scrollIntoView.mock.contexts[0]).toBe(rowOf(7))
      expect(window.location.hash).toBe("")
    })

    it("opens the page that holds the project when the page in the URL does not", async () => {
      // Opened from desktop page 2 (rows 6 to 10), back on a phone: row 9 is on page 3 of three rows.
      mockViewport(false)
      onScreen("LI")
      const updates: UrlUpdateEvent[] = []
      window.location.hash = "#project-9"
      renderPanel("?network=anvil&page=2", (event) => updates.push(event))
      await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
      expect(footer("7 to 9 of 12 projects")).toBeInTheDocument()
      expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole("link", { name: "Project #9" }).closest("li"))
      await vi.waitFor(() => expect(updates.at(-1)?.searchParams.get("page")).toBe("3"))
      expect(updates.at(-1)?.options.history).toBe("replace")
    })

    it("writes the page to the URL before it drops the hash", async () => {
      // Dropping the hash first would put the old page back in the URL, and nuqs would follow it.
      mockViewport(false)
      onScreen("LI")
      const order: string[] = []
      const replaceState = window.history.replaceState.bind(window.history)
      vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
        order.push("hash dropped")
        replaceState(...args)
      })
      window.location.hash = "#project-10"
      renderPanel("?network=anvil&page=2", (event) => order.push(`page ${event.searchParams.get("page")}`))
      await vi.waitFor(() => expect(order).toContain("hash dropped"))
      expect(order).toEqual(["page 4", "hash dropped"])
      expect(footer("10 to 12 of 12 projects")).toBeInTheDocument()
    })

    it("leaves the hash of another history entry alone when the reader moves on before the scroll", async () => {
      vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
      try {
        onScreen("TR")
        window.location.hash = "#project-7"
        renderPanel("?network=anvil&page=2")
        await act(async () => {}) // the page already matches; the scroll waits for the next frame
        window.location.hash = "#project-3" // Back to an entry that returns to another project
        await act(async () => vi.advanceTimersToNextFrame())
        expect(scrollIntoView).not.toHaveBeenCalled()
        expect(window.location.hash).toBe("#project-3")
      } finally {
        vi.useRealTimers()
      }
    })

    it("follows a hash replaced before the page write to the project it now names", async () => {
      vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
      try {
        mockViewport(false)
        onScreen("LI")
        const updates: UrlUpdateEvent[] = []
        window.location.hash = "#project-10" // phone page 4, but the URL says page 2
        renderPanel("?network=anvil&page=2", (event) => updates.push(event))
        // Back to an entry that returns to project 8, on phone page 3, before the write for page 4.
        await act(async () => {
          window.location.hash = "#project-8"
          window.dispatchEvent(new HashChangeEvent("hashchange"))
        })
        for (let frame = 0; frame < 4; frame++) await act(async () => vi.advanceTimersToNextFrame())
        expect(updates.map((event) => event.searchParams.get("page"))).toEqual(["3"])
        expect(footer("7 to 9 of 12 projects")).toBeInTheDocument()
        expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole("link", { name: "Project #8" }).closest("li"))
      } finally {
        vi.useRealTimers()
      }
    })

    it("rewrites a page past the end, so a longer list later cannot move the reader off the project", async () => {
      // Opened from phone page 4 (rows 10 to 12), back at desktop width: row 12 is on page 3.
      onScreen("TR")
      const updates: UrlUpdateEvent[] = []
      window.location.hash = "#project-12"
      renderPanel("?network=anvil&page=4", (event) => updates.push(event))
      await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
      expect(footer("11 to 12 of 12 projects")).toBeInTheDocument()
      await vi.waitFor(() => expect(updates.at(-1)?.searchParams.get("page")).toBe("3"))
      expect(updates.at(-1)?.options.history).toBe("replace")
    })

    it("drops the hash when no row matches the filters, so clearing them does not jump", async () => {
      window.location.hash = "#project-3"
      renderPanel("?network=anvil&q=99")
      expect(screen.getByText("No matching projects")).toBeInTheDocument()
      await vi.waitFor(() => expect(window.location.hash).toBe(""))
    })

    it("drops a hash that arrives while no row matches the filters", async () => {
      renderPanel("?network=anvil&q=99")
      expect(screen.getByText("No matching projects")).toBeInTheDocument()
      await act(async () => {
        window.location.hash = "#project-8"
        window.dispatchEvent(new HashChangeEvent("hashchange"))
      })
      await vi.waitFor(() => expect(window.location.hash).toBe(""))
    })

    it("stays on the page in the URL when the project is filtered out", async () => {
      onScreen("TR")
      window.location.hash = "#project-12"
      renderPanel("?network=anvil&state=ISSUED&page=2")
      await vi.waitFor(() => expect(window.location.hash).toBe(""))
      expect(footer("6 to 10 of 10 projects")).toBeInTheDocument()
      expect(scrollIntoView).not.toHaveBeenCalled()
    })
  })

  it("keeps digits only in the search box", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil", (event) => updates.push(event))
    await user.type(screen.getByRole("textbox", { name: "Find project ID" }), "a1b")
    expect(screen.getByRole("textbox", { name: "Find project ID" })).toHaveValue("1")
    expect(updates.at(-1)?.searchParams.get("q")).toBe("1")
  })

  it("keeps the page when a stripped letter leaves the search unchanged", async () => {
    const user = userEvent.setup()
    renderPanel("?network=anvil&page=2")
    await user.type(screen.getByRole("textbox", { name: "Find project ID" }), "a")
    expect(footer("6 to 10 of 12 projects")).toBeInTheDocument()
  })
})

describe("RegistryPanel empty states", () => {
  it("says the registry has no projects", () => {
    query.current = loaded(registrySnapshot([]))
    renderPanel()
    expect(screen.getByText("No projects yet")).toBeInTheDocument()
    expect(screen.getByText("This registry has no registered projects.")).toBeInTheDocument()
    expect(screen.queryByRole("textbox", { name: "Find project ID" })).toBeNull()
    expect(screen.getByText("Gross issued")).toBeInTheDocument()
  })

  it("offers Clear filters when nothing matches, and clearing restores the rows", async () => {
    const user = userEvent.setup()
    const updates: UrlUpdateEvent[] = []
    renderPanel("?network=anvil&q=99&state=REGISTERED", (event) => updates.push(event))
    expect(screen.getByText("No matching projects")).toBeInTheDocument()
    expect(screen.getByText("Try another project ID or state.")).toBeInTheDocument()
    expect(metricTexts().every((text) => text !== undefined && /\d/.test(text))).toBe(true)

    await user.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(updates.at(-1)?.searchParams.has("q")).toBe(false)
    expect(updates.at(-1)?.searchParams.has("state")).toBe(false)
    expect(screen.getByRole("textbox", { name: "Find project ID" })).toHaveValue("")
    expect(screen.getByRole("combobox", { name: "Filter by state" })).toHaveTextContent("All states")
    expect(screen.getByText("1 to 5 of 12 projects")).toBeInTheDocument()
  })
})
