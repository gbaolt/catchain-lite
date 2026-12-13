import { afterEach, describe, expect, it, vi } from "vitest"

async function loadNetworks(env: { anvil?: string; sepolia?: string }) {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_RPC_URL_31337", env.anvil ?? "")
  vi.stubEnv("NEXT_PUBLIC_RPC_URL_11155111", env.sepolia ?? "")
  return import("@/lib/networks")
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("DEFAULT_NETWORK", () => {
  it("is the first configured network", async () => {
    const { DEFAULT_NETWORK } = await loadNetworks({ anvil: "http://a", sepolia: "http://s" })
    expect(DEFAULT_NETWORK.slug).toBe("anvil")
  })

  it("is Sepolia when only Sepolia is configured", async () => {
    const { DEFAULT_NETWORK, READ_NETWORKS } = await loadNetworks({ sepolia: "http://s" })
    expect(DEFAULT_NETWORK.slug).toBe("sepolia")
    expect(READ_NETWORKS.find((network) => network.slug === "anvil")?.configured).toBe(false)
  })

  it("falls back to Anvil when nothing is configured", async () => {
    const { DEFAULT_NETWORK } = await loadNetworks({})
    expect(DEFAULT_NETWORK.slug).toBe("anvil")
  })
})
