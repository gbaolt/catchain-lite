"use client"

import { createSerializer } from "nuqs"

import { dashboardParsers, useDashboardQuery } from "@/lib/url-state"

// A project link always names its network, even the default one, so it opens the same registry anywhere.
const serializeDashboard = createSerializer({
  ...dashboardParsers,
  network: dashboardParsers.network.withOptions({ clearOnDefault: false }),
})

/** Project page URL that keeps the reader's tab, network and filters. */
export function useProjectHref(): (id: bigint) => string {
  const [query] = useDashboardQuery()
  return (id) => serializeDashboard(`/projects/${id.toString()}`, { ...query, project: null })
}
