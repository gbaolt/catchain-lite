"use client"

import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"
import { createSerializer } from "nuqs"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { dashboardParsers, useDashboardQuery } from "@/lib/url-state"

const serializeDashboard = createSerializer(dashboardParsers)

/** Registry URL with the reader's tab, network and filters, minus the open project. */
export function useRegistryHref() {
  const [query] = useDashboardQuery()
  return serializeDashboard("/", { ...query, project: null })
}

export function BackToRegistry() {
  const href = useRegistryHref()
  return (
    <Link href={href} className={cn(buttonVariants({ variant: "ghost" }), "-ml-2.5 self-start")}>
      <ArrowLeftIcon data-icon="inline-start" />
      Back to registry
    </Link>
  )
}
