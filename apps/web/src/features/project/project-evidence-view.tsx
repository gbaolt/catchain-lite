"use client"

import type { Hex } from "viem"

import { CreditSplit } from "@/components/credit-split"
import { HexValue } from "@/components/hex-value"
import { StateBadge } from "@/components/state-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  digestReferences,
  formatBps,
  type Criterion,
  type ProjectEvent,
  type ProjectRecord,
} from "@/lib/chain"
import { formatQuantity } from "@/lib/format"
import { cn } from "@/lib/utils"

import { BackToRegistry } from "./back-link"
import { DocumentCheck } from "./document-check"

const UNIT = "tCO₂e"

export type ProjectEvidenceViewProps = {
  project: ProjectRecord
  /** Deployment.key of the snapshot, so a check never carries over to another chain. */
  deploymentKey: string
  /** The project's events in chain order, from selectProjectEvents. */
  events: ProjectEvent[]
  headBlock: bigint
  networkName: string
}

export function ProjectEvidenceView({ project, deploymentKey, events, headBlock, networkName }: ProjectEvidenceViewProps) {
  const references = digestReferences(project)
  // A new chain, project or logged digest starts a fresh check; a poll of the same record does not.
  const checkKey = [deploymentKey, project.id, ...references.map((r) => r.digest)].join(":")
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 py-6">
      <BackToRegistry from={project.id} />
      <ProjectHeading project={project} headBlock={headBlock} networkName={networkName} />
      <IssuanceSummary project={project} />
      <nav aria-label="Sections" className="flex gap-4 text-xs underline-offset-4 lg:hidden">
        <a href="#timeline" className="underline">Timeline</a>
        <a href="#criteria" className="underline">CI breakdown</a>
        <a href="#document" className="underline">Check PDF</a>
      </nav>
      <div className="grid min-w-0 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <section aria-labelledby="timeline" className="flex min-w-0 flex-col gap-3">
          <h2 id="timeline" className="text-lg font-semibold">Project timeline</h2>
          <Timeline events={events} />
        </section>
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-labelledby="criteria" className="flex min-w-0 flex-col gap-3">
            <h2 id="criteria" className="text-lg font-semibold">Credibility index</h2>
            <CriteriaBreakdown project={project} />
          </section>
          <section aria-labelledby="document" className="flex min-w-0 flex-col gap-3">
            <h2 id="document" className="text-lg font-semibold">Check a document</h2>
            <DocumentCheck key={checkKey} references={references} />
          </section>
        </div>
      </div>
    </div>
  )
}

function ProjectHeading({ project, headBlock, networkName }: Omit<ProjectEvidenceViewProps, "events" | "deploymentKey">) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tabular-nums sm:text-3xl">Project #{project.id.toString()}</h1>
        <StateBadge state={project.state} />
      </div>
      <dl className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <Meta term="Year">
          <span className="tabular-nums">{project.year.toString()}</span>
        </Meta>
        <Meta term="Entity">
          <HexValue value={project.entity} label="entity address" />
        </Meta>
        <Meta term="Certifier">
          {project.certifier === null ? (
            <span>Not assigned</span>
          ) : (
            <HexValue value={project.certifier} label="certifier address" />
          )}
        </Meta>
        <Meta term="Read">
          <span className="tabular-nums">
            {networkName} at block {formatQuantity(headBlock)}
          </span>
        </Meta>
      </dl>
    </div>
  )
}

function Meta({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="flex min-w-0 items-center">{children}</dd>
    </div>
  )
}

function IssuanceSummary({ project }: { project: ProjectRecord }) {
  const { issuance, revocation } = project
  // A project that never reached issuance has no credit record. It is not zero.
  const pending = project.state === "VERIFIED" ? "Awaiting issuance" : "Not issued"
  return (
    <section aria-label="Issuance" className="-mx-4 flex min-w-0 sm:-mx-10 flex-col gap-5 bg-muted/60 px-page py-5">
      <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
        <Metric term="Reward issued (tradeable)">
          {issuance === null ? pending : `${formatQuantity(issuance.reward)} ${UNIT}`}
        </Metric>
        <Metric term="Buffer (locked)">
          {issuance === null ? pending : `${formatQuantity(issuance.buffer)} ${UNIT}`}
        </Metric>
        <Metric term="Serial range">
          {issuance === null
            ? "None"
            : issuance.gross === 0n
              ? "No serials"
              : `${formatQuantity(issuance.serialStart)} to ${formatQuantity(issuance.serialEnd)}`}
        </Metric>
        <Metric term="Credibility index">
          {issuance === null ? pending : `${formatQuantity(issuance.ciBps)} bps (${formatBps(issuance.ciBps)}%)`}
        </Metric>
      </dl>
      {issuance === null ? null : <CreditSplit reward={issuance.reward} buffer={issuance.buffer} unit={UNIT} />}
      {revocation === null ? null : issuance === null ? (
        <p className="border-l-2 border-destructive pl-3 text-xs font-medium text-destructive">
          Project revoked before issuance. No credits were minted or burned.
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2 border-l-2 border-destructive pl-3 text-xs">
          <p className="font-medium text-destructive">Credits revoked. Issuance history is retained.</p>
          <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 tabular-nums">
            <Meta term="Burned from entity">
              {formatQuantity(revocation.burned)} {UNIT}
            </Meta>
            <Meta term="Burned from buffer">
              {formatQuantity(revocation.fromBuffer)} {UNIT}
            </Meta>
            <Meta term="Reason hash">
              <DigestValue value={revocation.reason} label="revocation reason hash" />
            </Meta>
          </dl>
        </div>
      )}
      {project.retired > 0n ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          {formatQuantity(project.retired)} {UNIT} of this project&apos;s reward has been retired.
        </p>
      ) : null}
    </section>
  )
}

function Metric({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{term}</dt>
      <dd className="text-base font-medium tabular-nums sm:text-xl">{children}</dd>
    </div>
  )
}

const ZERO_HASH = /^0x0{64}$/i

function DigestValue({ value, label }: { value: Hex; label: string }) {
  return ZERO_HASH.test(value) ? <span>None</span> : <HexValue value={value} label={label} />
}

type TimelineEntry = { title: string; detail: string | null; tone: "default" | "destructive" }

function describe(event: ProjectEvent): TimelineEntry {
  switch (event.name) {
    case "ProjectRegistered":
      return { title: "Project registered", detail: `Expected ${formatQuantity(event.args.expectedT)} ${UNIT}`, tone: "default" }
    case "CertifierAssigned":
      return { title: "Certifier assigned", detail: null, tone: "default" }
    case "ProjectValidated":
      return event.args.ok
        ? { title: "Project validated", detail: null, tone: "default" }
        : { title: "Project rejected", detail: "Validation failed", tone: "destructive" }
    case "MonitoringReported":
      return {
        title: "Monitoring report submitted",
        detail: `${event.args.onTime ? "On time" : "Late"}, ${event.args.disclosed.toString()} of 6 disclosures`,
        tone: "default",
      }
    case "Verified":
      return { title: "Verification completed", detail: `Verified ${formatQuantity(event.args.verifiedT)} ${UNIT}`, tone: "default" }
    case "CreditsIssued":
      return {
        title: "Credits issued",
        detail: `${formatQuantity(event.args.reward)} reward, ${formatQuantity(event.args.buffer)} buffer`,
        tone: "default",
      }
    case "Revoked":
      // Registry.vy:410 also revokes a VERIFIED project, which burns nothing.
      if (event.args.burned === 0n && event.args.fromBuffer === 0n) {
        return { title: "Project revoked", detail: "No credits burned", tone: "destructive" }
      }
      return {
        title: "Credits revoked",
        detail: `${formatQuantity(event.args.burned)} burned, ${formatQuantity(event.args.fromBuffer)} from buffer`,
        tone: "destructive",
      }
    case "Retired":
      return { title: "Credits retired", detail: `${formatQuantity(event.args.amount)} ${UNIT}`, tone: "default" }
  }
}

function Timeline({ events }: { events: ProjectEvent[] }) {
  // Newest first; the snapshot keeps block, transaction and log order.
  const newestFirst = [...events].reverse()
  return (
    <ol className="flex w-full min-w-0 flex-col">
      {newestFirst.map((event, index) => {
        const entry = describe(event)
        return (
          <li key={`${event.ref.blockHash}:${event.ref.logIndex}`} className="flex min-w-0 gap-4 border-b py-3">
            <span
              aria-hidden
              className={cn(
                "mt-1.5 size-2 shrink-0 rounded-full",
                entry.tone === "destructive" ? "bg-destructive" : index === 0 ? "bg-chart-4" : "bg-chart-1"
              )}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h3 className={cn("text-sm font-medium", entry.tone === "destructive" && "text-destructive")}>
                {entry.title}
              </h3>
              {entry.detail === null ? null : (
                <span className="text-xs text-muted-foreground tabular-nums">{entry.detail}</span>
              )}
              <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="tabular-nums">Block {formatQuantity(event.ref.blockNumber)}</span>
                <HexValue value={event.ref.transactionHash} label="transaction hash" />
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function CriteriaBreakdown({ project }: { project: ProjectRecord }) {
  const { verification } = project
  if (verification === null) {
    return <p className="text-xs text-muted-foreground">No verification yet, so no criteria are recorded.</p>
  }
  // Registry.vy:319 packs five objective criteria, then five certifier scores.
  const objective = verification.criteria.slice(0, 5)
  const subjective = verification.criteria.slice(5)
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Criterion</TableHead>
          <TableHead>Source</TableHead>
          <TableHead className="text-right">Score</TableHead>
          <TableHead className="text-right">Percent</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <GroupRow label="Objective criteria" />
        {objective.map((c) => (
          <CriterionRow key={c.key} criterion={c} />
        ))}
        <GroupRow label="Subjective criteria" />
        {subjective.map((c) => (
          <CriterionRow key={c.key} criterion={c} />
        ))}
      </TableBody>
    </Table>
  )
}

function GroupRow({ label }: { label: string }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableHead colSpan={4} scope="colgroup" className="pt-4 text-muted-foreground">
        {label}
      </TableHead>
    </TableRow>
  )
}

function CriterionRow({ criterion }: { criterion: Criterion }) {
  return (
    <TableRow>
      <TableCell className="font-medium">{criterion.label}</TableCell>
      <TableCell className="text-muted-foreground">
        {criterion.source === "on-chain" ? "On-chain" : "Certifier-attested"}
      </TableCell>
      <TableCell className="text-right tabular-nums">{formatQuantity(BigInt(criterion.bps))} bps</TableCell>
      <TableCell className="text-right tabular-nums">{formatBps(criterion.bps)}%</TableCell>
    </TableRow>
  )
}
