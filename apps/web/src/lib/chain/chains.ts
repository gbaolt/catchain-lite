import {
  createPublicClient,
  getAddress,
  http,
  isAddress,
  zeroAddress,
  type Address,
  type Chain,
  type PublicClient,
} from "viem"
import { foundry, sepolia } from "viem/chains"

import { rawDeployments } from "./contracts"

export const READ_CHAINS = [
  { id: 31337, slug: "anvil", name: "Anvil" },
  { id: 11155111, slug: "sepolia", name: "Sepolia" },
] as const

export type ReadChainId = (typeof READ_CHAINS)[number]["id"]
export type ReadChainSlug = (typeof READ_CHAINS)[number]["slug"]

const VIEM_CHAINS: Record<ReadChainId, Chain> = { 31337: foundry, 11155111: sepolia }

// Next inlines NEXT_PUBLIC_* only when each name is written out in full.
const RPC_URLS: Record<ReadChainId, string | undefined> = {
  31337: process.env.NEXT_PUBLIC_RPC_URL_31337,
  11155111: process.env.NEXT_PUBLIC_RPC_URL_11155111,
}

export function isReadChainId(value: unknown): value is ReadChainId {
  return READ_CHAINS.some((c) => c.id === value)
}

export function parseReadChainSlug(slug: string | null | undefined): ReadChainId | null {
  return READ_CHAINS.find((c) => c.slug === slug)?.id ?? null
}

export type Deployment = {
  chainId: ReadChainId
  registry: Address
  carbonCredit: Address
  credibilityIndex: Address
  deployBlock: bigint
  /** Stable identity: chain, registry address and deploy block. */
  key: string
}

function parseAddress(value: unknown): Address | null {
  if (typeof value !== "string" || !isAddress(value, { strict: false })) return null
  const address = getAddress(value)
  return address === zeroAddress ? null : address
}

function parseBlock(value: unknown): bigint | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value)
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value)
  return null
}

/** Validates one generated deployment entry. Returns null for anything incomplete. */
export function parseDeployment(raw: unknown): Deployment | null {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  if (!isReadChainId(r.chainId)) return null
  const registry = parseAddress(r.registry)
  const carbonCredit = parseAddress(r.carbonCredit)
  const credibilityIndex = parseAddress(r.credibilityIndex)
  const deployBlock = parseBlock(r.deployBlock)
  if (!registry || !carbonCredit || !credibilityIndex || deployBlock === null) return null
  return {
    chainId: r.chainId,
    registry,
    carbonCredit,
    credibilityIndex,
    deployBlock,
    key: `${r.chainId}:${registry.toLowerCase()}:${deployBlock}`,
  }
}

export function findDeployment(chainId: ReadChainId, raws: readonly unknown[] = rawDeployments) {
  const matches = raws.map(parseDeployment).filter((d) => d?.chainId === chainId)
  // Two entries for one chain are ambiguous: refuse rather than guess.
  return matches.length === 1 ? matches[0] : null
}

export type ReadTarget =
  | { status: "ready"; chainId: ReadChainId; deployment: Deployment; client: PublicClient }
  | { status: "unavailable"; chainId: ReadChainId; reason: "rpc" | "deployment"; message: string }

const clients = new Map<string, PublicClient>()

/** Wallet-free read target for one chain. Never holds a signer. */
export function getReadTarget(chainId: ReadChainId): ReadTarget {
  const rpcUrl = RPC_URLS[chainId]
  if (!rpcUrl) {
    return { status: "unavailable", chainId, reason: "rpc", message: "Network unavailable" }
  }
  const deployment = findDeployment(chainId)
  if (!deployment) {
    return { status: "unavailable", chainId, reason: "deployment", message: "Deployment unavailable" }
  }
  const cacheKey = `${chainId}:${rpcUrl}`
  let client = clients.get(cacheKey)
  if (!client) {
    client = createPublicClient({
      chain: VIEM_CHAINS[chainId],
      // JSON-RPC batching sends each round of projects(id) reads as one request.
      transport: http(rpcUrl, { batch: { batchSize: 100 } }),
    }) as PublicClient
    clients.set(cacheKey, client)
  }
  return { status: "ready", chainId, deployment, client }
}

/** Chains with both an RPC URL and a valid deployment, in READ_CHAINS order. */
export function configuredReadChains(): ReadChainId[] {
  return READ_CHAINS.map((c) => c.id).filter((id) => getReadTarget(id).status === "ready")
}
