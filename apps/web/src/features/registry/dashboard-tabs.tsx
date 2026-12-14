"use client"

import { Suspense, useEffect, useRef } from "react"

import { resetAppScroll } from "@/components/providers"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { NycSimulation } from "@/features/nyc/nyc-simulation"
import { DASHBOARD_TABS, useDashboardQuery, type DashboardTab } from "@/lib/url-state"

import { CiHistoryPanel } from "./ci-history-panel"
import { RegistryPanel } from "./registry-panel"
import { CiHistorySkeleton, RegistrySkeleton, SimulationSkeleton } from "./skeletons"

const TAB_LABELS: Record<DashboardTab, string> = {
  registry: "Registry",
  "ci-history": "CI history",
  nyc: "NYC simulation",
}

function TabNav() {
  return (
    <div className="px-page sticky top-0 z-30 border-b bg-background/95 backdrop-blur-sm">
      <TabsList variant="line" className="w-full justify-start gap-1 p-0 sm:gap-4">
        {DASHBOARD_TABS.map((tab) => (
          <TabsTrigger key={tab} value={tab} className="flex-none px-1.5 text-sm sm:px-2">
            {TAB_LABELS[tab]}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  )
}

/** The three tab labels with Registry selected, until the URL is readable. */
export function DashboardTabsFallback() {
  return (
    <Tabs value="registry" className="gap-0">
      <TabNav />
    </Tabs>
  )
}

/** Tab list bound to the `tab` URL parameter. Only the selected panel mounts. */
export function DashboardTabs() {
  const [{ tab }, setQuery] = useDashboardQuery()
  const previousTab = useRef(tab)

  useEffect(() => {
    if (previousTab.current !== tab) {
      previousTab.current = tab
      resetAppScroll()
    }
  }, [tab])

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        const next = DASHBOARD_TABS.find((candidate) => candidate === value)
        if (next !== undefined) void setQuery({ tab: next })
      }}
      className="gap-0"
    >
      <TabNav />
      <TabsContent value="registry" className="min-w-0">
        <Suspense fallback={<RegistrySkeleton />}>
          <RegistryPanel />
        </Suspense>
      </TabsContent>
      <TabsContent value="ci-history" className="min-w-0">
        <Suspense fallback={<CiHistorySkeleton />}>
          <CiHistoryPanel />
        </Suspense>
      </TabsContent>
      <TabsContent value="nyc" className="min-w-0">
        <Suspense fallback={<SimulationSkeleton />}>
          <NycSimulation />
        </Suspense>
      </TabsContent>
    </Tabs>
  )
}
