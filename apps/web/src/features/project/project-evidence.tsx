"use client"

import Link from "next/link"
import { FileQuestionIcon, SearchXIcon, ServerOffIcon } from "lucide-react"

import { EmptyState, ErrorState } from "@/components/query-states"
import { buttonVariants } from "@/components/ui/button"
import { selectProject, selectProjectEvents, SnapshotError } from "@/lib/chain"
import { useRegistrySnapshot } from "@/lib/chain/query"
import { dashboardParsers, useReadNetwork } from "@/lib/url-state"

import { useRegistryHref } from "./back-link"
import { ProjectEvidenceSkeleton } from "./project-evidence-skeleton"
import { ProjectEvidenceView } from "./project-evidence-view"

/** The route segment as typed; validated here because links can carry anything. */
export function ProjectEvidence({ rawId }: { rawId: string }) {
  const id = dashboardParsers.project.parse(rawId)
  if (id === null) {
    return (
      <Centered>
        <EmptyState
          icon={FileQuestionIcon}
          title="Invalid project ID"
          description="Project IDs are positive whole numbers, such as 1 or 42."
          action={<RegistryButton />}
        />
      </Centered>
    )
  }
  return <ProjectEvidenceForId id={id} />
}

function ProjectEvidenceForId({ id }: { id: bigint }) {
  const { network } = useReadNetwork()
  const { target, data: snapshot, error, refetch, isFetching } = useRegistrySnapshot(network.id)

  if (target.status === "unavailable") {
    return (
      <Centered>
        <EmptyState
          icon={ServerOffIcon}
          title={target.message}
          description={
            target.reason === "deployment"
              ? `There is no registry address for ${network.name}.`
              : `No RPC endpoint is configured for ${network.name}.`
          }
        />
      </Centered>
    )
  }

  if (snapshot === undefined) {
    if (error === null) return <ProjectEvidenceSkeleton />
    return (
      <Centered>
        <ErrorState
          title="Could not load project"
          description={
            error instanceof SnapshotError && error.code === "incomplete"
              ? "The network did not return a complete block range."
              : `The ${network.name} RPC request failed.`
          }
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      </Centered>
    )
  }

  const project = selectProject(snapshot, id)
  if (project === null) {
    return (
      <Centered>
        <EmptyState
          icon={SearchXIcon}
          title="Project not found"
          description={`No project #${id.toString()} is registered on ${network.name} at block ${snapshot.head.number.toString()}.`}
          action={<RegistryButton />}
        />
      </Centered>
    )
  }

  return (
    <ProjectEvidenceView
      project={project}
      deploymentKey={snapshot.deployment.key}
      events={selectProjectEvents(snapshot, id)}
      headBlock={snapshot.head.number}
      networkName={network.name}
    />
  )
}

function RegistryButton() {
  const href = useRegistryHref()
  return (
    <Link href={href} className={buttonVariants({ variant: "outline" })}>
      Back to registry
    </Link>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="px-page flex flex-1 items-center justify-center py-10">{children}</div>
}
