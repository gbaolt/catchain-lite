import { afterEach, describe, expect, it, vi } from "vitest"

const ANVIL_DEPLOYMENT = {
  chainId: 31337,
  registry: "0x1111111111111111111111111111111111111111",
  carbonCredit: "0x2222222222222222222222222222222222222222",
  credibilityIndex: "0x3333333333333333333333333333333333333333",
  deployBlock: 1,
}
const SEPOLIA_DEPLOYMENT = { ...ANVIL_DEPLOYMENT, chainId: 11155111 }

async function loadNetworks(env: { anvil?: string; sepolia?: string }, deployments: unknown[]) {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_RPC_URL_31337", env.anvil ?? "")
  vi.stubEnv("NEXT_PUBLIC_RPC_URL_11155111", env.sepolia ?? "")
  vi.doMock("@/lib/chain/contracts", () => ({ rawDeployments: deployments }))
  return import("@/lib/networks")
}

afterEach(() => {
  vi.doUnmock("@/lib/chain/contracts")
  vi.unstubAllEnvs()
})

// Each case re-imports viem and the chain layer after resetModules, which can pass 5s under load.
describe("READ_NETWORKS availability", { timeout: 30_000 }, () => {
  it("is configured only with both an RPC URL and a deployment", async () => {
    const { DEFAULT_NETWORK, READ_NETWORKS } = await loadNetworks(
      { anvil: "http://a", sepolia: "http://s" },
      [ANVIL_DEPLOYMENT, SEPOLIA_DEPLOYMENT]
    )
    expect(READ_NETWORKS.map((network) => network.configured)).toEqual([true, true])
    expect(DEFAULT_NETWORK.slug).toBe("anvil")
  })

  it("does not treat an RPC URL alone as a deployment", async () => {
    const { DEFAULT_NETWORK, READ_NETWORKS } = await loadNetworks(
      { anvil: "http://a", sepolia: "http://s" },
      []
    )
    expect(READ_NETWORKS.map((network) => network.unavailable)).toEqual([
      "Deployment unavailable",
      "Deployment unavailable",
    ])
    expect(DEFAULT_NETWORK.slug).toBe("anvil")
  })

  it("defaults to Sepolia when only Sepolia has a deployment and RPC", async () => {
    const { DEFAULT_NETWORK, READ_NETWORKS } = await loadNetworks({ anvil: "http://a", sepolia: "http://s" }, [
      SEPOLIA_DEPLOYMENT,
    ])
    expect(DEFAULT_NETWORK.slug).toBe("sepolia")
    expect(READ_NETWORKS[0].unavailable).toBe("Deployment unavailable")
  })

  it("reports a deployment without an RPC URL as Network unavailable", async () => {
    const { DEFAULT_NETWORK, READ_NETWORKS } = await loadNetworks({}, [ANVIL_DEPLOYMENT])
    expect(READ_NETWORKS[0].unavailable).toBe("Network unavailable")
    expect(DEFAULT_NETWORK.slug).toBe("anvil")
  })
})
