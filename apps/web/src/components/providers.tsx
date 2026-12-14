"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { NuqsAdapter } from "nuqs/adapters/next/app"
import { WagmiProvider } from "wagmi"

import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { wagmiConfig } from "@/lib/wagmi"

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // One quick retry, then surface the error so the screen offers Retry.
        retry: 1,
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  })
}

export const APP_SCROLL_CONTAINER_ID = "app-scroll-container"

export function resetAppScroll() {
  const container = document.getElementById(APP_SCROLL_CONTAINER_ID)
  if (container) {
    container.scrollTop = 0
    container.scrollLeft = 0
  }
  window.scrollTo(0, 0)
}

export function ScrollReset() {
  const pathname = usePathname()
  const previousPathname = React.useRef(pathname)

  React.useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual"
    }
  }, [])

  React.useEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname
      if (!window.location.hash) resetAppScroll()
    }
  }, [pathname])

  return null
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(makeQueryClient)

  return (
    <ThemeProvider>
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          <NuqsAdapter>
            <ScrollReset />
            <TooltipProvider>{children}</TooltipProvider>
          </NuqsAdapter>
        </QueryClientProvider>
      </WagmiProvider>
    </ThemeProvider>
  )
}
