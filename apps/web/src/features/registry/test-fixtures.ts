// Test-only registry data shaped like the reader's output. Never imported by app code.
import type { Address } from "viem"

import { eventsOf, issuedProject, ref, snapshotOf } from "@/features/project/test-fixtures"
import type { ChainEventName } from "@/lib/chain/events"
import type { ProjectRecord, ReadTarget, Snapshot } from "@/lib/chain"

export type QueryState = {
  target: ReadTarget
  data: Snapshot | undefined
  error: Error | null
  isFetching: boolean
  refetch: () => Promise<unknown>
}

export function readyTarget(snapshot: Snapshot): ReadTarget {
  return {
    status: "ready",
    chainId: 31337,
    deployment: snapshot.deployment,
    // The views never touch the client; the mock replaces every read.
    client: {} as Extract<ReadTarget, { status: "ready" }>["client"],
  }
}

export function loaded(snapshot: Snapshot): QueryState {
  return { target: readyTarget(snapshot), data: snapshot, error: null, isFetching: false, refetch: async () => undefined }
}

type IssuanceSpec = { ciBps: bigint; reward: bigint; buffer: bigint; block?: number; logIndex?: number }

/** An ISSUED project (or the state given) with its own entity and issuance block. */
export function projectOf(id: number, spec: IssuanceSpec | null, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const entity = `0x${id.toString(16).padStart(40, "0")}` as Address
  const issuance =
    spec === null
      ? null
      : {
          ciBps: spec.ciBps,
          reward: spec.reward,
          buffer: spec.buffer,
          gross: spec.reward + spec.buffer,
          serialStart: BigInt(id) * 1000n,
          serialEnd: BigInt(id) * 1000n + spec.reward + spec.buffer - 1n,
          ref: ref(spec.block ?? 800 + id, spec.logIndex ?? 0),
        }
  return issuedProject({ id: BigInt(id), entity, issuance, ...(spec === null ? { state: "VERIFIED" } : {}), ...overrides })
}

/** A snapshot whose totals and event counts are the sums over the given records. */
export function registrySnapshot(projects: ProjectRecord[], head = 900n): Snapshot {
  const base = snapshotOf(projects, head)
  const sum = (pick: (p: ProjectRecord) => bigint) => projects.reduce((acc, p) => acc + pick(p), 0n)
  const reward = sum((p) => p.issuance?.reward ?? 0n)
  const buffer = sum((p) => p.issuance?.buffer ?? 0n)
  const revokedBurned = sum((p) => p.revocation?.burned ?? 0n)
  const revokedFromBuffer = sum((p) => p.revocation?.fromBuffer ?? 0n)
  const eventCounts = { ...base.eventCounts }
  for (const event of projects.flatMap(eventsOf)) eventCounts[event.name as ChainEventName] += 1
  eventCounts.Retired = projects.filter((p) => p.retired > 0n).length
  return {
    ...base,
    totals: {
      projects: projects.length,
      reward,
      buffer,
      gross: reward + buffer,
      retired: sum((p) => p.retired),
      revokedBurned,
      revokedFromBuffer,
      revoked: revokedBurned + revokedFromBuffer,
    },
    eventCounts,
  }
}

export { ref }
