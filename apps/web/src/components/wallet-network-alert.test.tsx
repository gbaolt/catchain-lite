// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { createConfig, http, mock, WagmiProvider } from "wagmi"
import { connect, disconnect, getAccount } from "wagmi/actions"
import { foundry, mainnet, sepolia } from "wagmi/chains"

import { WalletNetworkAlert } from "@/components/wallet-network-alert"
import { renderWithProviders } from "@/test/render"

function makeWalletConfig() {
  return createConfig({
    chains: [mainnet, foundry, sepolia],
    connectors: [mock({ accounts: ["0x0000000000000000000000000000000000000001"] })],
    transports: { [mainnet.id]: http(), [foundry.id]: http(), [sepolia.id]: http() },
  })
}

function renderAlert(config: ReturnType<typeof makeWalletConfig>, searchParams = "") {
  return renderWithProviders(<WalletNetworkAlert />, {
    searchParams,
    wrap: (children) => (
      <WagmiProvider config={config} reconnectOnMount={false}>
        {children}
      </WagmiProvider>
    ),
  })
}

describe("WalletNetworkAlert", () => {
  it("renders nothing without a connected wallet", () => {
    renderAlert(makeWalletConfig())
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("offers one switch to the selected read network and hides once switched", async () => {
    const config = makeWalletConfig()
    const user = userEvent.setup()
    renderAlert(config, "?network=sepolia")
    await act(() => connect(config, { connector: config.connectors[0], chainId: mainnet.id }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Unsupported network")
    const buttons = screen.getAllByRole("button")
    expect(buttons).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Switch to Sepolia" }))

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(getAccount(config).chainId).toBe(sepolia.id)
    await disconnect(config)
  })

  it("stays hidden when the wallet is on a supported chain other than the read chain", async () => {
    const config = makeWalletConfig()
    renderAlert(config, "?network=sepolia")
    await act(() => connect(config, { connector: config.connectors[0], chainId: foundry.id }))
    expect(getAccount(config).status).toBe("connected")
    expect(screen.queryByRole("alert")).toBeNull()
    await disconnect(config)
  })
})
