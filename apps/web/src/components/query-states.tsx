import type { LucideIcon } from "lucide-react"
import { RotateCwIcon, TriangleAlertIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

type EmptyStateProps = {
  icon: LucideIcon
  title: string
  description: string
  /** At most one action, such as "Clear filters". */
  action?: React.ReactNode
}

/** Centered empty block: icon, title, one sentence, optional single action. */
export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <Empty className="min-h-44">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action === undefined ? null : <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}

type ErrorStateProps = {
  title: string
  description: string
  onRetry: () => void
  retrying?: boolean
}

/** A failed read. Never stands in for zero: the block shows this instead. */
export function ErrorState({ title, description, onRetry, retrying = false }: ErrorStateProps) {
  return (
    <EmptyState
      icon={TriangleAlertIcon}
      title={title}
      description={description}
      action={
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          <RotateCwIcon data-icon="inline-start" className={retrying ? "animate-spin" : undefined} />
          Retry
        </Button>
      }
    />
  )
}
