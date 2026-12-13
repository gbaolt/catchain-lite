import { Badge } from "@/components/ui/badge"
import { isFailedState, type ProjectState } from "@/lib/project-state"

/** Lifecycle state as text; REJECTED and REVOKED use the destructive badge. */
export function StateBadge({ state }: { state: ProjectState }) {
  return <Badge variant={isFailedState(state) ? "destructive" : "secondary"}>{state}</Badge>
}
