import { getReadTarget, isReadChainId, READ_CHAINS, type ReadChainId, type ReadChainSlug } from "@/lib/chain"

export { isReadChainId, type ReadChainId }

/**
 * Read networks with their availability. A network is configured only when
 * the data layer has both an RPC URL and a validated deployment for it.
 */
export const READ_NETWORKS = READ_CHAINS.map((chain) => {
  const target = getReadTarget(chain.id)
  return {
    ...chain,
    configured: target.status === "ready",
    /** "Deployment unavailable" or "Network unavailable"; null when ready. */
    unavailable: target.status === "ready" ? null : target.message,
  }
})

export type ReadNetwork = (typeof READ_NETWORKS)[number]
export type NetworkSlug = ReadChainSlug

export const NETWORK_SLUGS = READ_CHAINS.map((chain) => chain.slug)

export const DEFAULT_NETWORK: ReadNetwork =
  READ_NETWORKS.find((network) => network.configured) ?? READ_NETWORKS[0]

export function networkBySlug(slug: NetworkSlug): ReadNetwork {
  const network = READ_NETWORKS.find((candidate) => candidate.slug === slug)
  if (network === undefined) throw new Error(`Unknown network slug: ${slug}`)
  return network
}
