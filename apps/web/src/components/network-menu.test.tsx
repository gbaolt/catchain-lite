// @vitest-environment jsdom
import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UrlUpdateEvent } from "nuqs/adapters/testing"
import { describe, expect, it, vi } from "vitest"

import { NetworkMenu } from "@/components/network-menu"
import { renderWithProviders } from "@/test/render"

describe("NetworkMenu", () => {
  it("reads the network from the URL and ignores invalid values", () => {
    renderWithProviders(<NetworkMenu />, { searchParams: "?network=mainnet" })
    expect(screen.getByRole("button", { name: "Read network: Anvil" })).toBeInTheDocument()
  })

  it("selects a network with the keyboard and pushes it to the URL", async () => {
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>()
    const user = userEvent.setup()
    renderWithProviders(<NetworkMenu />, { onUrlUpdate })

    await user.tab()
    expect(screen.getByRole("button", { name: "Read network: Anvil" })).toHaveFocus()
    await user.keyboard("{Enter}")
    const sepolia = await screen.findByRole("menuitemradio", { name: /Sepolia/ })
    await user.keyboard("{ArrowDown}")
    expect(sepolia).toHaveFocus()
    await user.keyboard("{Enter}")

    expect(await screen.findByRole("button", { name: "Read network: Sepolia" })).toBeInTheDocument()
    const last = onUrlUpdate.mock.calls.at(-1)?.[0]
    expect(last?.queryString).toBe("?network=sepolia")
    expect(last?.options.history).toBe("push")
  })
})
