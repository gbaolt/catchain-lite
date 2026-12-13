import type { PublicClient } from "viem"

import type { Deployment } from "./chains"
import { carbonCreditAbi, registryAbi } from "./contracts"
import type { ChainReader } from "./snapshot"

/** ChainReader over a public client. Every read names the block it reads. */
export function createViemReader(client: PublicClient, deployment: Deployment): ChainReader {
  const registry = { address: deployment.registry, abi: registryAbi } as const
  const credit = { address: deployment.carbonCredit, abi: carbonCreditAbi } as const
  // Anvil has no Multicall3 contract; deployless multicall runs it from calldata.
  const deployless = !client.chain?.contracts?.multicall3
  // Deployless multicall returns its results as contract code, which EIP-170
  // caps at 24,576 bytes. Four reads return about 1.1 KB per project.
  const perCall = deployless ? 16 : Number.MAX_SAFE_INTEGER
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
      const rows = []
      for (let i = 0; i < ids.length; i += perCall) rows.push(...(await readBatch(ids.slice(i, i + perCall), blockNumber)))
      return rows
    },
  }

  /** One eth_call for the batch; any failed sub-call rejects the read. */
  async function readBatch(ids: readonly bigint[], blockNumber: bigint) {
    const results = await client.multicall({
      allowFailure: false,
      blockNumber,
      deployless,
      batchSize: 0,
      contracts: ids.flatMap((id) => [
        { ...registry, functionName: "projects", args: [id] } as const,
        { ...credit, functionName: "minted", args: [id] } as const,
        { ...credit, functionName: "retired", args: [id] } as const,
        { ...credit, functionName: "revoked", args: [id] } as const,
      ]),
    })
    return ids.map((_, i) => {
      const [project, minted, retired, revoked] = results.slice(i * 4, i * 4 + 4) as [
        {
          state: number
          certifier: `0x${string}`
          pdd_hash: `0x${string}`
          v_hash: `0x${string}`
          r_hash: `0x${string}`
          verified_t: bigint
          criteria_packed: bigint
          ci_bps: bigint
          reward: bigint
        },
        bigint,
        bigint,
        bigint,
      ]
      return {
        state: project.state,
        certifier: project.certifier,
        pddHash: project.pdd_hash,
        vHash: project.v_hash,
        rHash: project.r_hash,
        verifiedT: project.verified_t,
        criteriaPacked: project.criteria_packed,
        ciBps: project.ci_bps,
        reward: project.reward,
        minted,
        retired,
        revoked,
      }
    })
  }
}
