// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TooltipProvider } from "@/components/ui/tooltip"
import { digestReferences } from "@/lib/chain"

import { DocumentCheck } from "./document-check"
import { issuedProject, MONITORING_PDF, VALIDATION_PDF, VERIFICATION_PDF, sha256Hex } from "./test-fixtures"

function renderCheck(project = issuedProject()) {
  return render(
    <TooltipProvider>
      <DocumentCheck references={digestReferences(project)} />
    </TooltipProvider>
  )
}

const fileInput = () => screen.getByLabelText(/PDF file to check/) as HTMLInputElement
const asFile = (bytes: Uint8Array, name: string) => new File([bytes.slice().buffer as ArrayBuffer], name, { type: "application/pdf" })
const status = () => screen.getByRole("status", { name: "Document check result" })

async function pick(user: ReturnType<typeof userEvent.setup>, option: string) {
  await user.click(screen.getByRole("combobox", { name: "Recorded document" }))
  await user.click(await screen.findByRole("option", { name: option }))
}

describe("DocumentCheck", () => {
  const fetchSpy = vi.fn()
  const xhrOpen = vi.fn()
  const beacon = vi.fn()

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchSpy)
    vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(xhrOpen)
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true })
  })

  afterEach(() => {
    // The file stays local: no check may start a request of any kind.
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhrOpen).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("matches a known PDF against the digest its event logged", async () => {
    const user = userEvent.setup()
    renderCheck()
    // Newest recorded event is selected first: verification.
    await user.upload(fileInput(), asFile(VERIFICATION_PDF, "verification-09.pdf"))
    expect(await screen.findByText("Match")).toBeInTheDocument()
    expect(screen.getByText("The PDF and recorded document have identical bytes.")).toBeInTheDocument()
    expect(screen.getByText("verification-09.pdf")).toBeInTheDocument()
  })

  it("reports a mismatch when one byte of the PDF changes", async () => {
    const user = userEvent.setup()
    renderCheck()
    const changed = VERIFICATION_PDF.slice()
    changed[changed.length - 1] ^= 0x01
    expect(sha256Hex(changed)).not.toBe(sha256Hex(VERIFICATION_PDF))
    await user.upload(fileInput(), asFile(changed, "verification-09-edited.pdf"))
    expect(await screen.findByText("Mismatch")).toHaveAttribute("data-variant", "destructive")
    expect(screen.getByText("The PDF differs from the recorded SHA-256 hash.")).toBeInTheDocument()
  })

  it("keeps validation and verification v_hash apart", async () => {
    const user = userEvent.setup()
    renderCheck()
    // The validation PDF does not match the verification digest...
    await user.upload(fileInput(), asFile(VALIDATION_PDF, "validation-09.pdf"))
    expect(await screen.findByText("Mismatch")).toBeInTheDocument()
    // ...but does match the digest the validation event logged.
    await pick(user, "Validation report")
    await user.upload(fileInput(), asFile(VALIDATION_PDF, "validation-09.pdf"))
    expect(await screen.findByText("Match")).toBeInTheDocument()
  })

  it("checks the monitoring report against r_hash", async () => {
    const user = userEvent.setup()
    renderCheck()
    await pick(user, "Monitoring report")
    await user.upload(fileInput(), asFile(MONITORING_PDF, "report-09.pdf"))
    expect(await screen.findByText("Match")).toBeInTheDocument()
  })

  it("says there is no reference when the event logged a zero digest", async () => {
    const user = userEvent.setup()
    renderCheck()
    await pick(user, "Project design document")
    expect(screen.getByText("No on-chain hash")).toBeInTheDocument()
    expect(fileInput()).toBeDisabled()
    expect(screen.getByRole("button", { name: "Choose PDF" })).toBeDisabled()
  })

  it("lists only events that happened", async () => {
    const user = userEvent.setup()
    renderCheck(issuedProject({ state: "ASSIGNED", validation: null, monitoring: null, verification: null, issuance: null }))
    // Registration is the only recorded event and its digest is zero.
    expect(screen.getByText("No on-chain hash")).toBeInTheDocument()
    await user.click(screen.getByRole("combobox", { name: "Recorded document" }))
    expect(await screen.findAllByRole("option")).toHaveLength(1)
  })

  it("shows a file error, not a mismatch, when the browser cannot read the file", async () => {
    const user = userEvent.setup()
    renderCheck()
    const broken = asFile(VERIFICATION_PDF, "locked.pdf")
    broken.arrayBuffer = () => Promise.reject(new DOMException("unreadable", "NotReadableError"))
    await user.upload(fileInput(), broken)
    expect(await screen.findByText("File error")).toBeInTheDocument()
    expect(screen.queryByText("Mismatch")).toBeNull()
  })

  it("drops a result that finishes after the reader switched documents", async () => {
    const user = userEvent.setup()
    renderCheck()
    let release: (buffer: ArrayBuffer) => void = () => {}
    const slow = asFile(VERIFICATION_PDF, "slow.pdf")
    slow.arrayBuffer = () => new Promise((resolve) => (release = resolve))
    await user.upload(fileInput(), slow)
    await waitFor(() => expect(status()).toHaveTextContent("Hashing"))
    await pick(user, "Validation report")
    release(VERIFICATION_PDF.slice().buffer as ArrayBuffer)
    await waitFor(() => expect(status()).toHaveTextContent("Choose a PDF to compare"))
    expect(screen.queryByText("Match")).toBeNull()
  })
})
