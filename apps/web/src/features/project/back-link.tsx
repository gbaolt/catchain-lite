"use client"

import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"
import { createSerializer } from "nuqs"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { dashboardParsers, useDashboardQuery } from "@/lib/url-state"

const serializeDashboard = createSerializer(dashboardParsers)

/**
 * Registry URL with the reader's tab, network, filters and page, minus the open project.
 * Given the project the reader came from, it also points at that project's row.
 */
export function useRegistryHref(from?: bigint) {
  const [query] = useDashboardQuery()
  const href = serializeDashboard("/", { ...query, project: null })
  return from === undefined ? href : `${href}#project-${from.toString()}`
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
