import { zeroAddress, type Address, type Hex } from "viem"

import type { Deployment } from "./chains"
import { decodeCriteria, type Criterion } from "./criteria"
import {
  CHAIN_EVENT_NAMES,
  compareRefs,
  decodeChainEvent,
  logKey,
  type CertifiedEvent,
  type ChainEvent,
  type ChainEventName,
  type LogRef,
  type ProjectEvent,
  type RawLog,
} from "./events"

export const PROJECT_STATES = [
  "REGISTERED",
  "ASSIGNED",
  "VALIDATED",
  "REJECTED",
  "REPORTED",
  "VERIFIED",
  "ISSUED",
  "REVOKED",
] as const
export type ProjectState = (typeof PROJECT_STATES)[number]

/** Registry.vy:47-55. State 0 (NONE) never belongs to a registered project. */
export function projectStateOf(code: number): ProjectState | null {
  return PROJECT_STATES[code - 1] ?? null
}

/**
 * Contract state of one project at the snapshot head: projects(id) from the
 * Registry plus the per-id counters of CarbonCredit. Every field is checked
 * against the events, so a missing log fails the read instead of showing zero.
 */
export type OnChainProject = {
  state: number
  certifier: Address
  pddHash: Hex
  vHash: Hex
  rHash: Hex
  verifiedT: bigint
  criteriaPacked: bigint
  ciBps: bigint
  reward: bigint
  minted: bigint
  retired: bigint
  revoked: bigint
}

export type Issuance = {
  ciBps: bigint
  /** Tradeable credits minted to the entity. */
  reward: bigint
  /** Credits locked in the buffer account. */
  buffer: bigint
  gross: bigint
  serialStart: bigint
  serialEnd: bigint
  ref: LogRef
}

export type ProjectRecord = {
  id: bigint
  entity: Address
  year: bigint
  expectedT: bigint
  /** From projects(id) at the head, not from the last event. */
  state: ProjectState
  /** From projects(id) at the head; null before assignment. */
  certifier: Address | null
  registration: { pddHash: Hex; ref: LogRef }
  assignments: { certifier: Address; ref: LogRef }[]
  validation: { ok: boolean; vHash: Hex; ref: LogRef } | null
  monitoring: { onTime: boolean; disclosed: bigint; rHash: Hex; ref: LogRef } | null
  verification: {
    certifier: Address
    verifiedT: bigint
    criteriaPacked: bigint
    criteria: Criterion[]
    vHash: Hex
    ref: LogRef
  } | null
  /** null means never issued, which is different from an issuance of zero. */
  issuance: Issuance | null
  retired: bigint
  revocation: { burned: bigint; fromBuffer: bigint; reason: Hex; ref: LogRef } | null
}

export type Totals = {
  projects: number
  reward: bigint
  buffer: bigint
  gross: bigint
  retired: bigint
  revokedBurned: bigint
  revokedFromBuffer: bigint
  revoked: bigint
}

export type Snapshot = {
  /** Chain, deployment and end block hash. */
  key: string
  chainId: number
  deployment: Deployment
  head: { number: bigint; hash: Hex }
  totals: Totals
  eventCounts: Record<ChainEventName, number>
  stateCounts: Record<ProjectState, number>
  projects: ReadonlyMap<bigint, ProjectRecord>
  /** Every decoded event in block, transaction and log order. */
  events: readonly ChainEvent[]
  certifications: readonly CertifiedEvent[]
}

export type SnapshotErrorCode = "chain-changed" | "incomplete" | "wrong-chain" | "aborted"

export class SnapshotError extends Error {
  readonly code: SnapshotErrorCode
  constructor(code: SnapshotErrorCode, message: string) {
    super(message)
    this.name = "SnapshotError"
    this.code = code
  }
}

/** The RPC reads a snapshot needs. createViemReader implements it for a PublicClient. */
export interface ChainReader {
  getChainId(): Promise<number>
  getBlock(at: bigint | "latest"): Promise<{ number: bigint; hash: Hex } | null>
  /** Logs of the Registry and CarbonCredit in [fromBlock, toBlock]. */
  getLogs(fromBlock: bigint, toBlock: bigint): Promise<RawLog[]>
  readNextId(blockNumber: bigint): Promise<bigint>
  /** One batched call per invocation, pinned to blockNumber. */
  readProjects(ids: readonly bigint[], blockNumber: bigint): Promise<OnChainProject[]>
}

export type ReadOptions = {
  /** Blocks per eth_getLogs call. Halved on failure down to one block. */
  chunkSize?: bigint
  /** Projects per batched contract read. */
  batchSize?: number
  signal?: AbortSignal
}

const DEFAULT_CHUNK = BigInt(10_000)
const DEFAULT_BATCH = 100

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new SnapshotError("aborted", "Read cancelled")
}

/**
 * Reads [fromBlock, toBlock] in bounded chunks. A failed chunk is split in half
 * and retried; a one-block chunk that still fails rethrows the RPC error.
 * Logs outside the range or still pending are dropped.
 */
export async function readEvents(
  reader: ChainReader,
  deployment: Deployment,
  fromBlock: bigint,
  toBlock: bigint,
  options: ReadOptions = {},
): Promise<ChainEvent[]> {
  const out: ChainEvent[] = []
  const chunk = options.chunkSize ?? DEFAULT_CHUNK
  if (chunk <= BigInt(0)) throw new RangeError("chunkSize must be positive")
  for (let start = fromBlock; start <= toBlock; start += chunk) {
    const end = start + chunk - BigInt(1)
    // Stack of ranges still to read inside this chunk; a failed range is split in half.
    const stack: [bigint, bigint][] = [[start, end < toBlock ? end : toBlock]]
    while (stack.length > 0) {
      throwIfAborted(options.signal)
      const [from, to] = stack.pop()!
      let logs: RawLog[]
      try {
        logs = await reader.getLogs(from, to)
      } catch (error) {
        if (from === to) throw error
        const mid = from + (to - from) / BigInt(2)
        stack.push([mid + BigInt(1), to], [from, mid])
        continue
      }
      for (const log of logs) {
        const event = decodeChainEvent(log, deployment)
        if (event && event.ref.blockNumber >= from && event.ref.blockNumber <= to) out.push(event)
      }
    }
  }
  return out
}

/**
 * Deduplicates by (blockHash, transactionHash, logIndex) and orders by block
 * and log index. Two hashes for one block number mean the chain changed while
 * the logs were read.
 */
export function mergeEvents(...batches: readonly (readonly ChainEvent[])[]): ChainEvent[] {
  const byKey = new Map<string, ChainEvent>()
  const hashAt = new Map<bigint, Hex>()
  for (const batch of batches) {
    for (const event of batch) {
      const seen = hashAt.get(event.ref.blockNumber)
      if (seen !== undefined && seen !== event.ref.blockHash) {
        throw new SnapshotError("chain-changed", `Block ${event.ref.blockNumber} changed during the read`)
      }
      hashAt.set(event.ref.blockNumber, event.ref.blockHash)
      byKey.set(logKey(event.ref), event)
    }
  }
  return [...byKey.values()].sort((a, b) => compareRefs(a.ref, b.ref))
}

function emptyCounts<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>
}

/** Pure: folds ordered events and head-block project state into a snapshot. */
export function buildSnapshot(input: {
  deployment: Deployment
  head: { number: bigint; hash: Hex }
  events: readonly ChainEvent[]
  onChain: ReadonlyMap<bigint, OnChainProject>
}): Snapshot {
  const { deployment, head, events, onChain } = input
  const projects = new Map<bigint, ProjectRecord>()
  const eventCounts = emptyCounts(CHAIN_EVENT_NAMES)
  const certifications: CertifiedEvent[] = []
  const totals: Totals = {
    projects: 0,
    reward: BigInt(0),
    buffer: BigInt(0),
    gross: BigInt(0),
    retired: BigInt(0),
    revokedBurned: BigInt(0),
    revokedFromBuffer: BigInt(0),
    revoked: BigInt(0),
  }

  for (const event of events) {
    eventCounts[event.name] += 1
    if (event.name === "Certified") {
      certifications.push(event)
      continue
    }
    if (event.name === "ProjectRegistered") {
      const a = event.args
      const current = onChain.get(a.id)
      const state = current ? projectStateOf(current.state) : null
      if (!current || !state) {
        throw new SnapshotError("incomplete", `No on-chain state for project ${a.id}`)
      }
      projects.set(a.id, {
        id: a.id,
        entity: a.entity,
        year: a.year,
        expectedT: a.expectedT,
        state,
        certifier: current.certifier === zeroAddress ? null : current.certifier,
        registration: { pddHash: a.pddHash, ref: event.ref },
        assignments: [],
        validation: null,
        monitoring: null,
        verification: null,
        issuance: null,
        retired: BigInt(0),
        revocation: null,
      })
      totals.projects += 1
      continue
    }
    const project = projects.get(event.args.id)
    if (!project) {
      throw new SnapshotError("incomplete", `${event.name} for unregistered project ${event.args.id}`)
    }
    applyProjectEvent(project, event, totals)
  }

  for (const p of projects.values()) reconcile(p, onChain.get(p.id)!)
  totals.gross = totals.reward + totals.buffer
  totals.revoked = totals.revokedBurned + totals.revokedFromBuffer
  const stateCounts = emptyCounts(PROJECT_STATES)
  for (const p of projects.values()) stateCounts[p.state] += 1

  return {
    key: `${deployment.key}:${head.hash}`,
    chainId: deployment.chainId,
    deployment,
    head,
    totals,
    eventCounts,
    stateCounts,
    projects,
    events,
    certifications,
  }
}

function applyProjectEvent(
  project: ProjectRecord,
  event: Exclude<ProjectEvent, { name: "ProjectRegistered" }>,
  totals: Totals,
) {
  switch (event.name) {
    case "CertifierAssigned":
      project.assignments.push({ certifier: event.args.certifier, ref: event.ref })
      return
    case "ProjectValidated":
      project.validation = { ok: event.args.ok, vHash: event.args.vHash, ref: event.ref }
      return
    case "MonitoringReported": {
      const a = event.args
      project.monitoring = { onTime: a.onTime, disclosed: a.disclosed, rHash: a.rHash, ref: event.ref }
      return
    }
    case "Verified": {
      const a = event.args
      project.verification = {
        certifier: a.certifier,
        verifiedT: a.verifiedT,
        criteriaPacked: a.criteriaPacked,
        criteria: decodeCriteria(a.criteriaPacked),
        vHash: a.vHash,
        ref: event.ref,
      }
      return
    }
    case "CreditsIssued": {
      const a = event.args
      const gross = a.reward + a.buffer
      project.issuance = {
        ciBps: a.ciBps,
        reward: a.reward,
        buffer: a.buffer,
        gross,
        serialStart: a.serialStart,
        serialEnd: a.serialStart + gross - BigInt(1),
        ref: event.ref,
      }
      totals.reward += a.reward
      totals.buffer += a.buffer
      return
    }
    case "Retired":
      project.retired += event.args.amount
      totals.retired += event.args.amount
      return
    case "Revoked": {
      const a = event.args
      project.revocation = { burned: a.burned, fromBuffer: a.fromBuffer, reason: a.reason, ref: event.ref }
      totals.revokedBurned += a.burned
      totals.revokedFromBuffer += a.fromBuffer
      return
    }
  }
}

const ZERO_HASH: Hex = `0x${"0".repeat(64)}`
/**
 * How far along the happy path each state is. REVOKED is reachable only from
 * VERIFIED or ISSUED (Registry.vy:410), so it implies every record up to
 * verification. REJECTED leaves the path after assignment.
 */
const STAGE: Record<ProjectState, number> = {
  REGISTERED: 0,
  ASSIGNED: 1,
  REJECTED: 1,
  VALIDATED: 2,
  REPORTED: 3,
  VERIFIED: 4,
  REVOKED: 4,
  ISSUED: 5,
}

/** Throws "incomplete" when the folded events disagree with contract state at the head. */
function reconcile(p: ProjectRecord, chain: OnChainProject) {
  const zero = BigInt(0)
  const lastVHash = p.verification?.vHash ?? p.validation?.vHash ?? ZERO_HASH
  const checks: [string, unknown, unknown][] = [
    ["pdd_hash", p.registration.pddHash, chain.pddHash],
    ["v_hash", lastVHash, chain.vHash],
    ["r_hash", p.monitoring?.rHash ?? ZERO_HASH, chain.rHash],
    ["verified_t", p.verification?.verifiedT ?? zero, chain.verifiedT],
    ["criteria_packed", p.verification?.criteriaPacked ?? zero, chain.criteriaPacked],
    ["ci_bps", p.issuance?.ciBps ?? zero, chain.ciBps],
    ["reward", p.issuance?.reward ?? zero, chain.reward],
    ["minted", p.issuance?.gross ?? zero, chain.minted],
    ["retired", p.retired, chain.retired],
    ["revoked", p.revocation ? p.revocation.burned + p.revocation.fromBuffer : zero, chain.revoked],
    // Every assignment, reassignment included, logs CertifierAssigned (Registry.vy:270).
    ["certifier", p.assignments.at(-1)?.certifier ?? zeroAddress, chain.certifier],
    ["assignment", STAGE[p.state] >= 1, p.assignments.length > 0],
    ["rejection", p.state === "REJECTED", p.validation?.ok === false],
    ["validation", STAGE[p.state] >= 2, p.validation?.ok === true],
    ["monitoring", STAGE[p.state] >= 3, p.monitoring !== null],
    ["verification", STAGE[p.state] >= 4, p.verification !== null],
    ["issuance", p.state === "ISSUED" || (p.state === "REVOKED" && p.issuance !== null), p.issuance !== null],
    ["revocation", p.state === "REVOKED", p.revocation !== null],
  ]
  for (const [field, fromEvents, fromChain] of checks) {
    if (typeof fromEvents === "string" && typeof fromChain === "string") {
      if (fromEvents.toLowerCase() === fromChain.toLowerCase()) continue
    } else if (fromEvents === fromChain) continue
    throw new SnapshotError("incomplete", `Project ${p.id}: events disagree with ${field} at the head block`)
  }
}

async function readOnChain(
  reader: ChainReader,
  ids: readonly bigint[],
  blockNumber: bigint,
  options: ReadOptions,
): Promise<Map<bigint, OnChainProject>> {
  const size = options.batchSize ?? DEFAULT_BATCH
  if (size <= 0) throw new RangeError("batchSize must be positive")
  const out = new Map<bigint, OnChainProject>()
  for (let i = 0; i < ids.length; i += size) {
    throwIfAborted(options.signal)
    const batch = ids.slice(i, i + size)
    const rows = await reader.readProjects(batch, blockNumber)
    if (rows.length !== batch.length) {
      throw new SnapshotError("incomplete", "Project batch returned the wrong number of rows")
    }
    batch.forEach((id, k) => out.set(id, rows[k]))
  }
  return out
}

/**
 * Reads the Registry at one fixed head block.
 *
 * With a previous snapshot of the same deployment whose head block is still
 * canonical, only blocks after that head are read. Any other previous
 * snapshot (reset chain, reorg, new deployment) is ignored and the snapshot is
 * rebuilt from the deploy block, so rows from a changed chain are never reused.
 */
export async function readSnapshot(
  reader: ChainReader,
  deployment: Deployment,
  previous?: Snapshot | null,
  options: ReadOptions = {},
): Promise<Snapshot> {
  throwIfAborted(options.signal)
  const chainId = await reader.getChainId()
  if (chainId !== deployment.chainId) {
    throw new SnapshotError("wrong-chain", `RPC serves chain ${chainId}, expected ${deployment.chainId}`)
  }
  const head = await reader.getBlock("latest")
  if (!head) throw new SnapshotError("incomplete", "RPC returned no head block")
  if (head.number < deployment.deployBlock) {
    throw new SnapshotError("chain-changed", "Head is below the deploy block")
  }

  let base: readonly ChainEvent[] = []
  let from = deployment.deployBlock
  if (previous && previous.deployment.key === deployment.key && previous.head.number <= head.number) {
    const prevHead = await reader.getBlock(previous.head.number)
    if (prevHead?.hash === previous.head.hash) {
      throwIfAborted(options.signal)
      if (previous.head.hash === head.hash) return previous
      base = previous.events
      from = previous.head.number + BigInt(1)
    }
  }

  const fresh = await readEvents(reader, deployment, from, head.number, options)
  const events = mergeEvents(base, fresh)
  if (events.some((e) => e.ref.blockNumber === head.number && e.ref.blockHash !== head.hash)) {
    throw new SnapshotError("chain-changed", `Logs of block ${head.number} come from another fork`)
  }
  const ids = events.filter((e) => e.name === "ProjectRegistered").map((e) => e.args.id)

  throwIfAborted(options.signal)
  const nextId = await reader.readNextId(head.number)
  if (nextId - BigInt(1) !== BigInt(ids.length)) {
    throw new SnapshotError("incomplete", `Read ${ids.length} registrations, Registry has ${nextId - BigInt(1)}`)
  }
  const onChain = await readOnChain(reader, ids, head.number, options)

  throwIfAborted(options.signal)
  const recheck = await reader.getBlock(head.number)
  if (recheck?.hash !== head.hash) {
    throw new SnapshotError("chain-changed", `Block ${head.number} changed during the read`)
  }
  return buildSnapshot({ deployment, head, events, onChain })
}

/** Retries a chain-changed read from the deploy block. Other errors surface. */
export async function readSnapshotWithRebuild(
  reader: ChainReader,
  deployment: Deployment,
  previous?: Snapshot | null,
  options: ReadOptions = {},
  attempts = 3,
): Promise<Snapshot> {
  for (let i = 1; ; i += 1) {
    try {
      return await readSnapshot(reader, deployment, i === 1 ? previous : null, options)
    } catch (error) {
      const retry = error instanceof SnapshotError && error.code === "chain-changed" && i < attempts
      if (!retry) throw error
    }
  }
}
