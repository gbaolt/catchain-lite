import { Skeleton } from "@/components/ui/skeleton"

const rows = (count: number) => Array.from({ length: count }, (_, i) => i)

/** Same blocks as the loaded registry: metrics, split bar, project list. */
export function RegistrySkeleton() {
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 pt-6 pb-9" aria-busy="true" aria-label="Loading registry">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
        {rows(4).map((i) => (
          <Skeleton key={i} className="h-[4.5rem]" />
        ))}
      </div>
      <Skeleton className="h-9" />
      <Skeleton className="h-8 w-48" />
      <div className="flex flex-col gap-2">
        {rows(5).map((i) => (
          <Skeleton key={i} className="h-24 md:h-[37px]" />
        ))}
      </div>
    </div>
  )
}

/** Same blocks as the loaded CI history: header, chart, record table. */
export function CiHistorySkeleton() {
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 pt-6 pb-9" aria-busy="true" aria-label="Loading CI history">
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-[236px] w-full sm:h-[290px]" />
      <div className="flex flex-col gap-2">
        {rows(5).map((i) => (
          <Skeleton key={i} className="h-[37px]" />
        ))}
      </div>
    </div>
  )
}

/** Stands in while the simulation panel loads. */
export function SimulationSkeleton() {
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 pt-6 pb-9" aria-busy="true" aria-label="Loading simulation">
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-[236px] w-full sm:h-[290px]" />
    </div>
  )
}
