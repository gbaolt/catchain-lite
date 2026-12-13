// @vitest-environment jsdom
import { useState } from "react"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders } from "@/test/render"
import type { ReadTarget, Snapshot } from "@/lib/chain"

import { ProjectEvidence } from "./project-evidence"
import { CRITERIA_SLOTS, issuedProject, ref, sha256Hex, snapshotOf, VERIFICATION_PDF } from "./test-fixtures"

type QueryState = {
  target: ReadTarget
  data: Snapshot | undefined
  error: Error | null
  isFetching: boolean
  refetch: () => Promise<unknown>
}

const query = vi.hoisted(() => ({ current: null as unknown as QueryState }))
vi.mock("@/lib/chain/query", () => ({ useRegistrySnapshot: () => query.current }))

const readyTarget = (snapshot: Snapshot): ReadTarget => ({
  status: "ready",
  chainId: 31337,
  deployment: snapshot.deployment,
  // The view never touches the client; the mock replaces every read.
  client: {} as Extract<ReadTarget, { status: "ready" }>["client"],
})

function loaded(snapshot: Snapshot): QueryState {
  return { target: readyTarget(snapshot), data: snapshot, error: null, isFetching: false, refetch: vi.fn() }
}

function renderPage(rawId: string, searchParams = "?network=anvil") {
  return renderWithProviders(<ProjectEvidence rawId={rawId} />, { searchParams })
}

beforeEach(() => {
  query.current = loaded(snapshotOf([issuedProject()]))
})

describe("ProjectEvidence states", () => {
  it.each(["abc", "0", "007", "-1", "1e3", "9.5"])("rejects the malformed ID %s", (rawId) => {
    renderPage(rawId)
    expect(screen.getByText("Invalid project ID")).toBeInTheDocument()
  })

  it("reports an unknown project instead of an empty record", () => {
    renderPage("404")
    expect(screen.getByText("Project not found")).toBeInTheDocument()
    expect(screen.getByText("No project #404 is registered on Anvil at block 900.")).toBeInTheDocument()
    expect(screen.queryByText(/tCO₂e/)).toBeNull()
  })

  it("says Deployment unavailable without reading", () => {
    query.current = {
      ...query.current,
      target: { status: "unavailable", chainId: 31337, reason: "deployment", message: "Deployment unavailable" },
      data: undefined,
    }
    renderPage("9")
    expect(screen.getByText("Deployment unavailable")).toBeInTheDocument()
    expect(screen.getByText("There is no registry address for Anvil.")).toBeInTheDocument()
  })

  it("shows a skeleton while the first snapshot loads", () => {
    query.current = { ...query.current, data: undefined, isFetching: true }
    renderPage("9")
    expect(screen.getByLabelText("Loading project")).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByText(/bps/)).toBeNull()
  })

  it("offers Retry when the RPC read fails, never zeros", async () => {
    const refetch = vi.fn().mockResolvedValue(undefined)
    query.current = { ...query.current, data: undefined, error: new Error("fetch failed"), refetch }
    renderPage("9")
    expect(screen.getByText("Could not load project")).toBeInTheDocument()
    expect(screen.queryByText(/^0 /)).toBeNull()
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }))
    expect(refetch).toHaveBeenCalledOnce()
  })

  it("links back to the registry with the network, filters and page it came from", () => {
    renderPage("9", "?network=sepolia&state=ISSUED&sort=id-desc&q=9&tab=registry&project=9&page=3")
    const href = screen.getByRole("link", { name: "Back to registry" }).getAttribute("href") ?? ""
    const url = new URL(href, "http://x")
    expect(url.hash).toBe("#project-9")
    const params = url.searchParams
    expect(params.get("page")).toBe("3")
    expect(params.get("network")).toBe("sepolia")
    expect(params.get("state")).toBe("ISSUED")
    expect(params.get("sort")).toBe("id-desc")
    expect(params.get("q")).toBe("9")
    expect(params.has("project")).toBe(false)
  })

  it.each([
    ["ci-history", "#issuance-9"],
    ["nyc", ""],
  ])("points the registry link from the %s tab at %s", (tab, hash) => {
    renderPage("9", `?network=anvil&tab=${tab}`)
    const href = screen.getByRole("link", { name: "Back to registry" }).getAttribute("href") ?? ""
    expect(new URL(href, "http://x").hash).toBe(hash)
  })
})

describe("ProjectEvidence record", () => {
  it("shows the issued record with reward and buffer apart", () => {
    renderPage("9")
    expect(screen.getByRole("heading", { level: 1, name: "Project #9" })).toBeInTheDocument()
    expect(screen.getAllByText("ISSUED")[0]).toHaveAttribute("data-variant", "secondary")
    const summary = screen.getByRole("region", { name: "Issuance" })
    expect(within(summary).getByText("2,400 tCO₂e")).toBeInTheDocument()
    expect(within(summary).getByText("600 tCO₂e")).toBeInTheDocument()
    expect(within(summary).getByText("24,917 to 27,916")).toBeInTheDocument()
    expect(within(summary).getByText("8,000 bps (80.00%)")).toBeInTheDocument()
    expect(within(summary).getByText("80.00% reward")).toBeInTheDocument()
    expect(within(summary).getByText("20.00% buffer")).toBeInTheDocument()
  })

  it("lists all ten criteria in slot order with bps and percent", () => {
    renderPage("9")
    const table = screen.getByRole("table")
    const rows = within(table)
      .getAllByRole("row")
      .filter((row) => within(row).queryAllByRole("cell").length > 0)
    const labels = ["CRR", "TIME", "FULF", "COMP", "TRAN", "Innovation", "Alignment", "Community", "Consistency", "Long-term"]
    expect(rows.map((row) => within(row).getAllByRole("cell")[0].textContent)).toEqual(labels)
    rows.forEach((row, i) => {
      const bps = CRITERIA_SLOTS[i]
      const cells = within(row).getAllByRole("cell")
      expect(cells[2]).toHaveTextContent(`${bps.toLocaleString("en-US")} bps`)
      expect(cells[3]).toHaveTextContent(`${(bps / 100).toFixed(2)}%`)
    })
    expect(within(rows[3]).getByText("10,000 bps")).toBeInTheDocument()
    expect(within(rows[3]).getByText("100.00%")).toBeInTheDocument()
    expect(within(rows[1]).getByText("On-chain")).toBeInTheDocument()
    expect(within(rows[0]).getByText("Certifier-attested")).toBeInTheDocument()
  })

  it("reads 10,000 bps as a full reward with an empty buffer", () => {
    const full = issuedProject()
    full.issuance = { ...full.issuance!, ciBps: 10_000n, reward: 3000n, buffer: 0n, gross: 3000n }
    query.current = loaded(snapshotOf([full]))
    renderPage("9")
    const summary = screen.getByRole("region", { name: "Issuance" })
    expect(within(summary).getByText("10,000 bps (100.00%)")).toBeInTheDocument()
    expect(within(summary).getByText("100.00% reward")).toBeInTheDocument()
    expect(within(summary).getByText("0.00% buffer")).toBeInTheDocument()
  })

  it("keeps a revoked issuance on record and marks REVOKED destructive", () => {
    const revoked = issuedProject({
      state: "REVOKED",
      revocation: { burned: 1800n, fromBuffer: 600n, reason: `0x${"ab".repeat(32)}`, ref: ref(870) },
    })
    query.current = loaded(snapshotOf([revoked]))
    renderPage("9")
    expect(screen.getAllByText("REVOKED")[0]).toHaveAttribute("data-variant", "destructive")
    const summary = screen.getByRole("region", { name: "Issuance" })
    expect(within(summary).getByText("Reward issued (tradeable)").nextSibling).toHaveTextContent("2,400 tCO₂e")
    expect(within(summary).getByText("Buffer (locked)").nextSibling).toHaveTextContent("600 tCO₂e")
    expect(within(summary).getByText("Credits revoked. Issuance history is retained.")).toBeInTheDocument()
    expect(within(summary).getByText("Burned from entity").nextSibling).toHaveTextContent("1,800 tCO₂e")
    expect(within(summary).getByText("Burned from buffer").nextSibling).toHaveTextContent("600 tCO₂e")
    expect(screen.getByText("Credits revoked")).toBeInTheDocument()
  })

  it("shows a verified project as awaiting issuance, not as zero", () => {
    query.current = loaded(snapshotOf([issuedProject({ state: "VERIFIED", issuance: null })]))
    renderPage("9")
    const summary = screen.getByRole("region", { name: "Issuance" })
    expect(within(summary).getAllByText("Awaiting issuance")).toHaveLength(3)
    expect(within(summary).getByText("None")).toBeInTheDocument()
    expect(within(summary).queryByText(/^0/)).toBeNull()
    expect(within(summary).queryByRole("meter")).toBeNull()
  })

  it("shows a rejection from ProjectValidated.ok", () => {
    const rejected = issuedProject({
      state: "REJECTED",
      validation: { ok: false, vHash: `0x${"cd".repeat(32)}`, ref: ref(756) },
      monitoring: null,
      verification: null,
      issuance: null,
    })
    query.current = loaded(snapshotOf([rejected]))
    renderPage("9")
    expect(screen.getAllByText("REJECTED")[0]).toHaveAttribute("data-variant", "destructive")
    expect(screen.getByText("Project rejected")).toBeInTheDocument()
    expect(screen.getAllByText("Not issued")).toHaveLength(3)
    expect(screen.getByText("No verification yet, so no criteria are recorded.")).toBeInTheDocument()
  })

  it("orders the timeline newest first with block and transaction references", () => {
    renderPage("9")
    const items = within(screen.getByRole("region", { name: "Project timeline" })).getAllByRole("listitem")
    expect(items.map((li) => within(li).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "Credits issued",
      "Verification completed",
      "Monitoring report submitted",
      "Project validated",
      "Certifier assigned",
      "Project registered",
    ])
    expect(within(items[0]).getByText("Block 842")).toBeInTheDocument()
    expect(within(items[0]).getByRole("button", { name: "Copy transaction hash" })).toBeInTheDocument()
  })

  it("shows a project revoked from VERIFIED as never issued, with nothing burned", () => {
    const revoked = issuedProject({
      state: "REVOKED",
      issuance: null,
      revocation: { burned: 0n, fromBuffer: 0n, reason: `0x${"ab".repeat(32)}`, ref: ref(870) },
    })
    query.current = loaded(snapshotOf([revoked]))
    renderPage("9")
    const summary = screen.getByRole("region", { name: "Issuance" })
    expect(within(summary).getByText("Project revoked before issuance. No credits were minted or burned.")).toBeInTheDocument()
    expect(within(summary).queryByText("Burned from entity")).toBeNull()
    expect(within(summary).getAllByText("Not issued")).toHaveLength(3)
    expect(screen.getByText("Project revoked")).toBeInTheDocument()
    expect(screen.getByText("No credits burned")).toBeInTheDocument()
  })
})

describe("ProjectEvidence document check across reads", () => {
  function Harness({ first }: { first: Snapshot }) {
    const [snapshot, setSnapshot] = useState(first)
    query.current = loaded(snapshot)
    return (
      <>
        <button onClick={() => setSnapshot(snapshotOf([...snapshot.projects.values()], snapshot.head.number + 1n))}>poll</button>
        <button onClick={() => setSnapshot(snapshotOf([issuedProject({ verification: { ...issuedProject().verification!, vHash: sha256Hex(new Uint8Array([1])) } })]))}>
          reorg
        </button>
        <ProjectEvidence rawId="9" />
      </>
    )
  }

  async function matchVerification(user: ReturnType<typeof userEvent.setup>) {
    const file = new File([VERIFICATION_PDF.slice().buffer as ArrayBuffer], "v.pdf", { type: "application/pdf" })
    await user.upload(screen.getByLabelText(/PDF file to check/), file)
    expect(await screen.findByText("Match")).toBeInTheDocument()
  }

  it("keeps a result while polls return the same record", async () => {
    const user = userEvent.setup()
    renderWithProviders(<Harness first={snapshotOf([issuedProject()])} />, { searchParams: "?network=anvil" })
    await matchVerification(user)
    await user.click(screen.getByRole("button", { name: "poll" }))
    expect(screen.getByText("Anvil at block 901")).toBeInTheDocument()
    expect(screen.getByText("Match")).toBeInTheDocument()
  })

  it("clears a result when the logged digest changes under the same project ID", async () => {
    const user = userEvent.setup()
    renderWithProviders(<Harness first={snapshotOf([issuedProject()])} />, { searchParams: "?network=anvil" })
    await matchVerification(user)
    await user.click(screen.getByRole("button", { name: "reorg" }))
    expect(screen.queryByText("Match")).toBeNull()
    expect(screen.getByText("Choose a PDF to compare with the recorded SHA-256 hash.")).toBeInTheDocument()
  })
})
