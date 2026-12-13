"use client"

import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"
import { createSerializer } from "nuqs"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { dashboardParsers, useDashboardQuery, type DashboardTab } from "@/lib/url-state"

const serializeDashboard = createSerializer(dashboardParsers)

// The row each dashboard tab gives a project; the NYC tab lists none.
const ROW_FRAGMENT: Record<DashboardTab, string | null> = {
  registry: "project",
  "ci-history": "issuance",
  nyc: null,
}

/**
 * Registry URL with the reader's tab, network, filters and page, minus the open project.
 * Given the project the reader came from, it also points at that project's row in the tab.
 */
export function useRegistryHref(from?: bigint) {
  const [query] = useDashboardQuery()
  const href = serializeDashboard("/", { ...query, project: null })
  const fragment = ROW_FRAGMENT[query.tab]
  return from === undefined || fragment === null ? href : `${href}#${fragment}-${from.toString()}`
}

export function BackToRegistry({ from }: { from?: bigint }) {
  const href = useRegistryHref(from)
  return (
    <Link href={href} className={cn(buttonVariants({ variant: "ghost" }), "-ml-2.5 self-start")}>
      <ArrowLeftIcon data-icon="inline-start" />
      Back to registry
    </Link>
  )
}
