import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { ProjectState } from "@/lib/chain"

// The destructive badge's light tint puts destructive text at 3.97:1. A solid destructive fill
// with background-colored text measures 4.77:1 on any surface; dark mode keeps the tint (above 4.5:1).
const FAILED_CONTRAST = "bg-destructive text-background dark:bg-destructive/20 dark:text-destructive"

/** Lifecycle state as text; REJECTED and REVOKED use the destructive badge. */
export function StateBadge({ state, className }: { state: ProjectState; className?: string }) {
  const failed = state === "REJECTED" || state === "REVOKED"
  return (
    <Badge variant={failed ? "destructive" : "secondary"} className={cn(failed && FAILED_CONTRAST, className)}>
      {state}
    </Badge>
  )
}
