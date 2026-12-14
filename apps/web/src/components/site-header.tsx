import { Suspense } from "react"
import { LayersIcon } from "lucide-react"

import { NetworkMenu, NetworkMenuFallback } from "@/components/network-menu"
import { ThemeToggle } from "@/components/theme-toggle"
import { Badge } from "@/components/ui/badge"

export function SiteHeader() {
  return (
    <header className="px-page sticky top-0 z-40 flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b bg-background/95 backdrop-blur-sm">
      <div className="flex min-w-0 items-center gap-2.5 text-base font-semibold">
        <LayersIcon aria-hidden className="size-6.5 shrink-0" strokeWidth={1.8} />
        <span className="truncate">CATchain-Lite</span>
        <Badge variant="secondary" className="hidden sm:inline-flex">
          Public
        </Badge>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        {/* Only the URL-bound control waits on search params; the header does not. */}
        <Suspense fallback={<NetworkMenuFallback />}>
          <NetworkMenu />
        </Suspense>
        <ThemeToggle />
      </div>
    </header>
  )
}
