"use client"

import type { ReactNode } from "react"
import { ServerOffIcon } from "lucide-react"

import { EmptyState, ErrorState } from "@/components/query-states"
import { SnapshotError, type Snapshot } from "@/lib/chain"
import { useRegistrySnapshot } from "@/lib/chain/query"
import type { ReadNetwork } from "@/lib/networks"
import { useReadNetwork } from "@/lib/url-state"

type SnapshotGateProps = {
  /** "Could not load registry": shown with Retry when no snapshot arrived. */
  errorTitle: string
  /** Same footprint as the loaded block. */
  skeleton: ReactNode
  children: (snapshot: Snapshot, network: ReadNetwork) => ReactNode
}

/**
 * Renders children only with a real snapshot. Unavailable networks, the first
 * load and a failed read each have their own block, so no metric or zero ever
 * appears without chain data behind it.
 */
export function SnapshotGate({ errorTitle, skeleton, children }: SnapshotGateProps) {
  const { network } = useReadNetwork()
  const { target, data: snapshot, error, refetch, isFetching } = useRegistrySnapshot(network.id)

  if (target.status === "unavailable") {
    return (
      <Centered>
        <EmptyState
          icon={ServerOffIcon}
          title={target.message}
          description={
            target.reason === "deployment"
              ? `There is no registry address for ${network.name}.`
              : `No RPC endpoint is configured for ${network.name}.`
          }
        />
      </Centered>
    )
  }

  if (snapshot === undefined) {
    if (error === null) return skeleton
    return (
      <Centered>
        <ErrorState
          title={errorTitle}
          description={
            error instanceof SnapshotError && error.code === "incomplete"
              ? "The network did not return a complete block range."
              : `The ${network.name} RPC request failed.`
          }
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      </Centered>
    )
  }

  return children(snapshot, network)
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="px-page flex items-center justify-center py-10">{children}</div>
}
