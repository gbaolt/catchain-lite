"use client"

import { useEffect } from "react"
import Link from "next/link"
import { ChartNoAxesColumnIcon } from "lucide-react"

import { EmptyState } from "@/components/query-states"
import { StateBadge } from "@/components/state-badge"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Snapshot } from "@/lib/chain"
import { formatQuantity } from "@/lib/format"

import { CiHistoryChart } from "./ci-history-chart"
import { clearHash, hashTarget, useHashTarget } from "@/lib/row-hash"
import { useProjectHref } from "./project-href"
import { awaitingIssuance, issuanceHistory } from "./registry-rows"
import { formatPercent, formatScore, pluralize } from "./score-text"
import { CiHistorySkeleton } from "./skeletons"
import { SnapshotGate } from "./snapshot-gate"

const NUMERIC = "text-right tabular-nums"
// Block and Percent repeat what the row link and score already say; narrow screens drop them.
const WIDE_ONLY = "hidden sm:table-cell"

/** CI history tab: the credibility index each project was issued with. */
export function CiHistoryPanel() {
  return (
    <SnapshotGate errorTitle="Could not load CI history" skeleton={<CiHistorySkeleton />}>
      {(snapshot) => <CiHistory snapshot={snapshot} />}
    </SnapshotGate>
  )
}

function CiHistory({ snapshot }: { snapshot: Snapshot }) {
  const projectHref = useProjectHref()
  useScrollToIssuanceHash()
  const history = issuanceHistory(snapshot)
  const awaiting = awaitingIssuance(snapshot)
  const latest = history.at(-1)

  if (latest === undefined) {
    return (
      <div className="px-page flex items-center justify-center py-10">
        <EmptyState
          icon={ChartNoAxesColumnIcon}
          title="No issuances yet"
          description="Credibility appears here once credits are issued."
        />
      </div>
    )
  }

  return (
    <div className="px-page min-w-0 pt-5 pb-9 sm:pt-6.5">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold sm:text-xl">Credibility at issuance</h2>
          <small className="block text-xs text-muted-foreground">
            {`${pluralize(history.length, "issuance")} · Through block ${formatQuantity(snapshot.head.number)}`}
          </small>
        </div>
        <Badge variant="secondary">
          {`Latest ${formatQuantity(latest.issuance.ciBps)} bps · ${formatPercent(latest.issuance.ciBps)}`}
        </Badge>
      </div>
      <CiHistoryChart points={history.map(({ project, issuance }) => ({ id: project.id, bps: issuance.ciBps }))} />
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="issuance-records-heading" className="mb-3.5 min-w-0 text-lg font-semibold sm:text-xl">
          Issuance records
        </h2>
        <small className="text-xs text-muted-foreground">Newest first · Credits in tCO₂e</small>
      </div>
      <Table aria-labelledby="issuance-records-heading" className="max-sm:[&_:is(td,th)]:px-1 max-sm:[&_:is(td,th):first-child]:pl-0 max-sm:[&_:is(td,th):last-child]:pr-0">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="pl-0">
              Project
            </TableHead>
            <TableHead scope="col" className={`${NUMERIC} ${WIDE_ONLY}`}>
              Block
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Score
            </TableHead>
            <TableHead scope="col" className={`${NUMERIC} ${WIDE_ONLY}`}>
              Percent
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Reward
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Buffer (locked)
            </TableHead>
            <TableHead scope="col" className={`${NUMERIC} pr-0`}>
              State
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...history].reverse().map(({ project, issuance }) => (
            <TableRow key={project.id.toString()} id={`issuance-${project.id}`}>
              <TableCell className="pl-0 tabular-nums">
                <Link href={projectHref(project.id)} className="underline underline-offset-3">
                  #{project.id.toString()}
                </Link>
              </TableCell>
              <TableCell className={`${NUMERIC} ${WIDE_ONLY}`}>{formatQuantity(issuance.ref.blockNumber)}</TableCell>
              <TableCell className={NUMERIC}>{formatScore(issuance.ciBps)}</TableCell>
              <TableCell className={`${NUMERIC} ${WIDE_ONLY}`}>{formatPercent(issuance.ciBps)}</TableCell>
              <TableCell className={NUMERIC}>{formatQuantity(issuance.reward)}</TableCell>
              <TableCell className={NUMERIC}>{formatQuantity(issuance.buffer)}</TableCell>
              <TableCell className="pr-0 text-right">
                <StateBadge state={project.state} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {awaiting.map((project) => (
        <p key={project.id.toString()} className="pt-4 text-[13px] text-muted-foreground">
          {`Project #${project.id} is verified and awaiting issuance. It has no issued score.`}
        </p>
      ))}
    </div>
  )
}

/**
 * "Back to registry" from a project opened here links to #issuance-<id>. The rows render only once
 * the snapshot loads, after Next has looked for the hash, so scroll to the row once it is laid out.
 */
function useScrollToIssuanceHash() {
  const id = useHashTarget("issuance")
  useEffect(() => {
    if (id === null) return
    // Cleared inside the frame: Strict Mode cancels the first frame and runs the effect again.
    const frame = requestAnimationFrame(() => {
      // Back may have replaced the hash before this frame; that run handles its own row.
      if (hashTarget("issuance") !== id) return
      document.getElementById(`issuance-${id}`)?.scrollIntoView({ block: "center" })
      clearHash()
    })
    return () => cancelAnimationFrame(frame)
  }, [id])
}
