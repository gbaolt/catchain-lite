import type { ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { NuqsTestingAdapter, type UrlUpdateEvent } from "nuqs/adapters/testing"

import { TooltipProvider } from "@/components/ui/tooltip"

type Options = {
  searchParams?: string
  onUrlUpdate?: (event: UrlUpdateEvent) => void
  wrap?: (children: ReactNode) => ReactNode
}

/** Renders with the same query, URL and tooltip context the app provides. */
export function renderWithProviders(ui: ReactNode, options: Options = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = (
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter
        searchParams={options.searchParams}
        onUrlUpdate={options.onUrlUpdate}
        hasMemory
      >
        <TooltipProvider>{ui}</TooltipProvider>
      </NuqsTestingAdapter>
    </QueryClientProvider>
  )
  return render(<>{options.wrap ? options.wrap(tree) : tree}</>)
}
