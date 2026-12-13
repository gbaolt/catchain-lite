import { Badge } from "@/components/ui/badge"
import type { ProjectState } from "@/lib/project-state"

/** Lifecycle state as text; REJECTED and REVOKED use the destructive badge. */
export function StateBadge({ state, className }: { state: ProjectState; className?: string }) {
  const failed = state === "REJECTED" || state === "REVOKED"
  return (
    <Badge variant={failed ? "destructive" : "secondary"} className={className}>
      {state}
    </Badge>
  )
}
