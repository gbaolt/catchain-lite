import "viem/window"
import { createConfig, http, injected } from "wagmi"
import { foundry, sepolia } from "wagmi/chains"

// Wallets are optional: the config only lets an already-connected wallet
// switch networks. Public reads go through the data layer's own clients.
//
// A targetless injected() reconnects only after a connect made in this app,
// which the public dashboard never asks for. Targeting window.ethereum makes
// wagmi check eth_accounts instead, so a wallet that already authorized this
// site is picked up without a prompt.
const browserWallet = injected({
  target: () => ({
    id: "browserWallet",
    name: "Browser wallet",
    provider: (window) => window?.ethereum,
  }),
})

export const wagmiConfig = createConfig({
  chains: [foundry, sepolia],
  connectors: [browserWallet],
  multiInjectedProviderDiscovery: false,
  ssr: true,
  transports: {
    [foundry.id]: http(process.env.NEXT_PUBLIC_RPC_URL_31337),
    [sepolia.id]: http(process.env.NEXT_PUBLIC_RPC_URL_11155111),
  },
})
