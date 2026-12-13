"use client"

import { Badge } from "@/components/ui/badge"
import { useRegistrySnapshot } from "@/lib/chain/query"
import { formatQuantity } from "@/lib/format"
import { useDashboardQuery, useReadNetwork } from "@/lib/url-state"

/** Right side of the title row: the head block, or the simulation marker. */
export function TitleMeta() {
  const [{ tab }] = useDashboardQuery()
  if (tab === "nyc") return <Badge variant="secondary">Simulation</Badge>
  return <ThroughBlock />
}

function ThroughBlock() {
  const { network } = useReadNetwork()
  const { data: snapshot } = useRegistrySnapshot(network.id)
  if (snapshot === undefined) return null
  return <small className="text-xs text-muted-foreground tabular-nums">Through block {formatQuantity(snapshot.head.number)}</small>
}
