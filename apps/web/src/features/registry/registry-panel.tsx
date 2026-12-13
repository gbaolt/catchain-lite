"use client"

import { CreditSplit } from "@/components/credit-split"
import type { Snapshot } from "@/lib/chain"
import { formatQuantity } from "@/lib/format"

import { ProjectsSection } from "./project-list"
import { outstanding } from "./registry-rows"
import { pluralize } from "./score-text"
import { RegistrySkeleton } from "./skeletons"
import { SnapshotGate } from "./snapshot-gate"

const UNIT = "tCO₂e"

/** Registry tab: chain-wide totals, the project list and the reconciliation. */
export function RegistryPanel() {
  return (
    <SnapshotGate errorTitle="Could not load registry" skeleton={<RegistrySkeleton />}>
      {(snapshot, network) => (
        <>
          <Metrics snapshot={snapshot} />
          <ProjectsSection snapshot={snapshot} networkSlug={network.slug} />
          <Reconciliation snapshot={snapshot} />
        </>
      )}
    </SnapshotGate>
  )
}

/** Totals come from the snapshot, never from the filtered rows. */
function Metrics({ snapshot }: { snapshot: Snapshot }) {
  const { totals, eventCounts } = snapshot
  const items = [
    { label: "Gross issued", value: totals.gross, note: pluralize(eventCounts.CreditsIssued, "issuance") },
    { label: "Reward issued", value: totals.reward, note: "Tradeable" },
    { label: "Buffer issued", value: totals.buffer, note: "Locked" },
    { label: "Retired", value: totals.retired, note: pluralize(eventCounts.Retired, "retirement") },
  ]
  return (
    <div className="px-page flex min-w-0 flex-col gap-6 pt-5 pb-6 sm:pt-8">
      <dl className="m-0 grid grid-cols-2 gap-x-2 gap-y-5 sm:gap-x-4 md:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="m-0 flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[25px] leading-9 font-semibold tracking-tight tabular-nums sm:text-[32px] sm:leading-11">
                {formatQuantity(item.value)}
              </span>
              <span className="text-xs text-muted-foreground">{UNIT}</span>
              <small className="block w-full text-xs text-muted-foreground">{item.note}</small>
            </dd>
          </div>
        ))}
      </dl>
      {eventCounts.CreditsIssued > 0 && totals.gross === 0n ? (
        // CreditSplit reads a zero total as "nothing issued"; here issuances exist but carry no credits.
        <p className="text-xs text-muted-foreground">
          {`${pluralize(eventCounts.CreditsIssued, "issuance")} carried no credits, so there is no reward and buffer split.`}
        </p>
      ) : (
        <CreditSplit reward={totals.reward} buffer={totals.buffer} unit={UNIT} />
      )}
    </div>
  )
}

function Reconciliation({ snapshot }: { snapshot: Snapshot }) {
  const { totals, eventCounts, head } = snapshot
  const counts = [
    pluralize(eventCounts.ProjectRegistered, "registration"),
    pluralize(eventCounts.CreditsIssued, "issuance"),
    pluralize(eventCounts.Certified, "certification"),
    pluralize(eventCounts.Retired, "retirement"),
    pluralize(eventCounts.Revoked, "revocation"),
  ].join(", ")
  return (
    <section aria-labelledby="reconciliation-heading" className="px-page min-w-0 border-t py-5">
      <h2 id="reconciliation-heading" className="mb-3 text-sm font-medium">
        Reconciliation · Block {formatQuantity(head.number)}
      </h2>
      <p className="text-xs tabular-nums">{counts}</p>
      <dl className="m-0 mt-3 flex flex-col gap-2 text-xs tabular-nums">
        <Line label="Revoked · Reward burned" value={totals.revokedBurned} />
        <Line label="Revoked · Locked buffer burned" value={totals.revokedFromBuffer} />
        <Line label="Outstanding after retirements and revocations" value={outstanding(totals)} strong />
      </dl>
    </section>
  )
}

function Line({ label, value, strong = false }: { label: string; value: bigint; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={strong ? "font-semibold" : "text-muted-foreground"}>{label}</dt>
      <dd className={strong ? "m-0 font-semibold" : "m-0"}>{`${formatQuantity(value)} ${UNIT}`}</dd>
    </div>
  )
}
