import type { Metadata } from "next"
import { Suspense } from "react"

import { ProjectEvidence } from "@/features/project/project-evidence"
import { ProjectEvidenceSkeleton } from "@/features/project/project-evidence-skeleton"

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  return { title: /^[1-9]\d{0,77}$/.test(id) ? `Project #${id} · CATchain-Lite` : "Project · CATchain-Lite" }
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
