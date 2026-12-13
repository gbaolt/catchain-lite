import type { PublicClient } from "viem"

import type { Deployment } from "./chains"
import { registryAbi } from "./contracts"
import type { ChainReader } from "./snapshot"

/** ChainReader over a public client. Every read names the block it reads. */
export function createViemReader(client: PublicClient, deployment: Deployment): ChainReader {
  const registry = { address: deployment.registry, abi: registryAbi } as const
  return {
    getChainId: () => client.getChainId(),
    async getBlock(at) {
      try {
        const block = at === "latest" ? await client.getBlock({ blockTag: "latest" }) : await client.getBlock({ blockNumber: at })
        if (block.number === null || block.hash === null) return null
        return { number: block.number, hash: block.hash }
      } catch (error) {
        // A block above a reset chain's head does not exist.
        if (error instanceof Error && error.name === "BlockNotFoundError") return null
        throw error
      }
    },
    getLogs: (fromBlock, toBlock) =>
      client.getLogs({ address: [deployment.registry, deployment.carbonCredit], fromBlock, toBlock }),
    readNextId: (blockNumber) => client.readContract({ ...registry, functionName: "next_id", blockNumber }),
    async readProjects(ids, blockNumber) {
      // The transport batches these calls into one JSON-RPC request.
      const rows = await Promise.all(
        ids.map((id) => client.readContract({ ...registry, functionName: "projects", args: [id], blockNumber })),
      )
      return rows.map((p) => ({ state: p.state, certifier: p.certifier }))
    },
  }
}
