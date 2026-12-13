// @vitest-environment jsdom
import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { HexValue } from "@/components/hex-value"
import { renderWithProviders } from "@/test/render"

const ADDRESS = "0x32D8a1b2c3d4e5f60718293a4b5c6d7e8f9032d8"

describe("HexValue", () => {
  it("shows a truncated value and keeps the full one in the title", () => {
    renderWithProviders(<HexValue value={ADDRESS} label="certifier address" />)
    const code = screen.getByText("0x32D8…32d8")
    expect(code).toHaveAttribute("title", ADDRESS)
  })

  it("copies the full value, not the truncated text", async () => {
    const user = userEvent.setup()
    renderWithProviders(<HexValue value={ADDRESS} label="certifier address" />)

    await user.click(screen.getByRole("button", { name: "Copy certifier address" }))

    expect(await navigator.clipboard.readText()).toBe(ADDRESS)
    expect(screen.getByRole("status")).toHaveTextContent("certifier address copied")
  })
})
