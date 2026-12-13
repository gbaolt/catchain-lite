import type { Metadata } from "next"
import { Suspense } from "react"

import { ProjectEvidence } from "@/features/project/project-evidence"
import { ProjectEvidenceSkeleton } from "@/features/project/project-evidence-skeleton"

type Props = { params: Promise<{ id: string }> }

// Server copy of the uint256 rule in dashboardParsers.project, which is client-only.
function isProjectId(id: string) {
  return /^[1-9]\d{0,77}$/.test(id) && BigInt(id) < 1n << 256n
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  return { title: isProjectId(id) ? `Project #${id} · CATchain-Lite` : "Project · CATchain-Lite" }
}

export default async function ProjectPage({ params }: Props) {
  const { id } = await params
  // The reader state lives in search params, so only the page body waits on them.
  return (
    <Suspense fallback={<ProjectEvidenceSkeleton />}>
      <ProjectEvidence rawId={id} />
    </Suspense>
  )
}
