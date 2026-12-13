"use client"

import { createSerializer } from "nuqs"

import { dashboardParsers, useDashboardQuery } from "@/lib/url-state"

// A project link always names its network, even the default one, so it opens the same registry anywhere.
const serializeDashboard = createSerializer({
  ...dashboardParsers,
  network: dashboardParsers.network.withOptions({ clearOnDefault: false }),
})

/**
 * Project page URL that keeps the reader's tab, network and filters. Given the project's row in the
 * registry list, it also starts the registry from that row, so "Back to registry" opens the page
 * that holds it at any width.
 */
export function useProjectHref(): (id: bigint, row?: number) => string {
  const [query] = useDashboardQuery()
  return (id, row) =>
    serializeDashboard(`/projects/${id.toString()}`, { ...query, project: null, from: row ?? query.from })
}
