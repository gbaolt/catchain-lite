import { Suspense } from "react"

import { DashboardTabs, DashboardTabsFallback } from "@/features/registry/dashboard-tabs"
import { TitleMeta } from "@/features/registry/title-meta"

export default function Page() {
  return (
    <>
      <div className="px-page flex min-h-18.5 items-center justify-between gap-3 sm:min-h-20">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight sm:text-[28px]">Credit registry</h1>
        {/* The right side reads the tab and the snapshot, so only it waits on the URL. */}
        <Suspense fallback={null}>
          <TitleMeta />
        </Suspense>
      </div>
      <Suspense fallback={<DashboardTabsFallback />}>
        <DashboardTabs />
      </Suspense>
    </>
  )
}
