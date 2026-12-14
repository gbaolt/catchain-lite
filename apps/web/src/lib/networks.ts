// Read networks the public dashboard supports. The data layer (`@/lib/chain`)
// owns RPC clients and deployments; the shell only needs ids, slugs and labels.
export const READ_NETWORKS = [
  {
    id: 31337,
    slug: "anvil",
    name: "Anvil",
    configured: Boolean(process.env.NEXT_PUBLIC_RPC_URL_31337),
  },
  {
    id: 11155111,
    slug: "sepolia",
    name: "Sepolia",
    configured: Boolean(process.env.NEXT_PUBLIC_RPC_URL_11155111),
  },
] as const

export type ReadNetwork = (typeof READ_NETWORKS)[number]
export type ReadChainId = ReadNetwork["id"]
export type NetworkSlug = ReadNetwork["slug"]

export const NETWORK_SLUGS = READ_NETWORKS.map((network) => network.slug)

export const DEFAULT_NETWORK: ReadNetwork =
  READ_NETWORKS.find((network) => network.configured) ?? READ_NETWORKS[0]

export function networkBySlug(slug: NetworkSlug): ReadNetwork {
  const network = READ_NETWORKS.find((candidate) => candidate.slug === slug)
  if (network === undefined) throw new Error(`Unknown network slug: ${slug}`)
  return network
}

export function isReadChainId(chainId: number): chainId is ReadChainId {
  return READ_NETWORKS.some((network) => network.id === chainId)
}
