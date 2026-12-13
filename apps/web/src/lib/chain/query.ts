"use client"

import { queryOptions, useQuery } from "@tanstack/react-query"

import { getReadTarget, type ReadChainId, type ReadTarget } from "./chains"
import { readSnapshotWithRebuild, SnapshotError, type Snapshot } from "./snapshot"
import { createViemReader } from "./viem-reader"

const POLL_MS = 12_000

/**
 * The key carries chain and deployment, so a response for one network lands
 * under its own key and is never shown for another. Switching networks also
 * aborts the old read through the query signal.
 */
export function snapshotQueryOptions(chainId: ReadChainId, target: ReadTarget = getReadTarget(chainId)) {
  const deploymentKey = target.status === "ready" ? target.deployment.key : null
  const queryKey = ["registry-snapshot", chainId, deploymentKey] as const
  return queryOptions({
    queryKey,
    enabled: target.status === "ready",
    refetchInterval: POLL_MS,
    // Each poll reads only new blocks; keep that previous snapshot in memory.
    gcTime: Infinity,
    retry: (count, error) => !(error instanceof SnapshotError && error.code === "wrong-chain") && count < 2,
    queryFn: async ({ signal, client }): Promise<Snapshot> => {
      if (target.status !== "ready") throw new Error(target.message)
      const previous = client.getQueryData<Snapshot>(queryKey)
      return readSnapshotWithRebuild(createViemReader(target.client, target.deployment), target.deployment, previous, {
        signal,
      })
    },
  })
}

/** Snapshot of the selected read chain plus why it is unavailable, if it is. */
export function useRegistrySnapshot(chainId: ReadChainId) {
  const target = getReadTarget(chainId)
  const query = useQuery(snapshotQueryOptions(chainId, target))
  return { target, ...query }
}
