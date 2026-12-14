import { Skeleton } from "@/components/ui/skeleton"

/** Same blocks and heights as the loaded project page. */
export function ProjectEvidenceSkeleton() {
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 py-6" aria-busy="true" aria-label="Loading project">
      <Skeleton className="h-8 w-36" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-6 w-full max-w-xl" />
      </div>
      <div className="-mx-4 grid grid-cols-2 gap-4 bg-muted/60 px-4 py-5 sm:-mx-10 sm:px-10 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-14" />
        ))}
        <Skeleton className="col-span-full h-10" />
      </div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-40" />
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-[30rem]" />
        </div>
      </div>
    </div>
  )
}
