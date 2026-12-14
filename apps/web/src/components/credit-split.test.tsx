// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { CreditSplit } from "@/components/credit-split"

describe("CreditSplit", () => {
  it("writes out tradeable reward and locked buffer separately", () => {
    render(<CreditSplit reward={22_332n} buffer={5_584n} />)
    expect(screen.getByText("79.99% reward")).toBeInTheDocument()
    expect(screen.getByText("20.01% buffer")).toBeInTheDocument()
    expect(screen.getByText("22,332 tCO₂e tradeable")).toBeInTheDocument()
    expect(screen.getByText("5,584 tCO₂e locked")).toBeInTheDocument()
    expect(screen.getByRole("meter")).toHaveAttribute(
      "aria-valuetext",
      "79.99% tradeable reward, 20.01% locked buffer"
    )
  })

  it("says nothing was issued instead of drawing a 0% bar", () => {
    render(<CreditSplit reward={0n} buffer={0n} />)
    expect(screen.getByText("No credits issued yet.")).toBeInTheDocument()
    expect(screen.queryByRole("meter")).toBeNull()
  })

  it("draws an all-buffer issuance as 0% reward", () => {
    render(<CreditSplit reward={0n} buffer={400n} />)
    expect(screen.getByText("0.00% reward")).toBeInTheDocument()
    expect(screen.getByText("100.00% buffer")).toBeInTheDocument()
  })
})
