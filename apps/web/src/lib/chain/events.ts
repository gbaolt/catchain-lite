import { decodeEventLog, isAddressEqual, type Address, type Hex } from "viem"

import { carbonCreditAbi, registryAbi } from "./contracts"

/** Where a log sits on chain. (blockHash, transactionHash, logIndex) identifies it. */
export type LogRef = {
  blockNumber: bigint
  blockHash: Hex
  transactionHash: Hex
  logIndex: number
}

type Ev<Name extends string, Args> = { name: Name; args: Args; ref: LogRef }

export type ProjectRegisteredEvent = Ev<
  "ProjectRegistered",
  { id: bigint; entity: Address; year: bigint; expectedT: bigint; pddHash: Hex }
>
export type CertifierAssignedEvent = Ev<"CertifierAssigned", { id: bigint; certifier: Address }>
export type ProjectValidatedEvent = Ev<"ProjectValidated", { id: bigint; ok: boolean; vHash: Hex }>
export type MonitoringReportedEvent = Ev<
  "MonitoringReported",
  { id: bigint; onTime: boolean; disclosed: bigint; rHash: Hex }
>
export type VerifiedEvent = Ev<
  "Verified",
  { id: bigint; certifier: Address; verifiedT: bigint; criteriaPacked: bigint; vHash: Hex }
>
export type CreditsIssuedEvent = Ev<
  "CreditsIssued",
  { id: bigint; entity: Address; ciBps: bigint; reward: bigint; buffer: bigint; serialStart: bigint }
>
export type RevokedEvent = Ev<"Revoked", { id: bigint; burned: bigint; fromBuffer: bigint; reason: Hex }>
export type RetiredEvent = Ev<
  "Retired",
  { account: Address; id: bigint; amount: bigint; year: bigint; claimHash: Hex }
>
/** Entity-year certification. Not a project event. */
export type CertifiedEvent = Ev<"Certified", { entity: Address; year: bigint; gap: bigint; retired: bigint }>

export type ProjectEvent =
  | ProjectRegisteredEvent
  | CertifierAssignedEvent
  | ProjectValidatedEvent
  | MonitoringReportedEvent
  | VerifiedEvent
  | CreditsIssuedEvent
  | RevokedEvent
  | RetiredEvent

export type ChainEvent = ProjectEvent | CertifiedEvent
export type ChainEventName = ChainEvent["name"]

export const CHAIN_EVENT_NAMES = [
  "ProjectRegistered",
  "CertifierAssigned",
  "ProjectValidated",
  "MonitoringReported",
  "Verified",
  "CreditsIssued",
  "Revoked",
  "Retired",
  "Certified",
] as const satisfies readonly ChainEventName[]

/** The fields of an eth_getLogs entry this reader uses. */
export type RawLog = {
  address: Address
  topics: readonly Hex[]
  data: Hex
  blockNumber: bigint | null
  blockHash: Hex | null
  transactionHash: Hex | null
  logIndex: number | null
}

export function logKey(ref: LogRef): string {
  return `${ref.blockHash}:${ref.transactionHash}:${ref.logIndex}`
}

/**
 * Block, then transaction, then log order. Log indexes count up across a whole
 * block, so within one block they already follow transaction order.
 */
export function compareRefs(a: LogRef, b: LogRef): number {
  if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1
  return a.logIndex - b.logIndex
}

function refOf(log: RawLog): LogRef | null {
  if (log.blockNumber === null || log.blockHash === null || log.transactionHash === null || log.logIndex === null) {
    return null // pending log: never part of a fixed-head snapshot
  }
  return {
    blockNumber: log.blockNumber,
    blockHash: log.blockHash,
    transactionHash: log.transactionHash,
    logIndex: log.logIndex,
  }
}

type Contracts = { registry: Address; carbonCredit: Address }

/**
 * Decodes one log into a ChainEvent. Returns null for logs the dashboard does
 * not use (ERC-1155 transfers, role and goal events) and for pending logs.
 * Throws when a known contract emits data that does not match its ABI.
 */
export function decodeChainEvent(log: RawLog, contracts: Contracts): ChainEvent | null {
  const ref = refOf(log)
  // Pending and anonymous logs carry nothing this reader decodes.
  if (!ref || log.topics.length === 0) return null
  if (isAddressEqual(log.address, contracts.registry)) return decodeRegistry(log, ref)
  if (isAddressEqual(log.address, contracts.carbonCredit)) return decodeCredit(log, ref)
  return null
}

function decodeRegistry(log: RawLog, ref: LogRef): ChainEvent | null {
  const topics = log.topics as [Hex, ...Hex[]]
  let decoded
  try {
    decoded = decodeEventLog({ abi: registryAbi, topics, data: log.data })
  } catch (error) {
    if (isUnknownEvent(error)) return null
    throw error
  }
  switch (decoded.eventName) {
    case "ProjectRegistered": {
      const a = decoded.args
      return { name: "ProjectRegistered", ref, args: { id: a.id, entity: a.entity, year: a.year, expectedT: a.expected_t, pddHash: a.pdd_hash } }
    }
    case "CertifierAssigned":
      return { name: "CertifierAssigned", ref, args: { id: decoded.args.id, certifier: decoded.args.certifier } }
    case "ProjectValidated": {
      const a = decoded.args
      return { name: "ProjectValidated", ref, args: { id: a.id, ok: a.ok, vHash: a.v_hash } }
    }
    case "MonitoringReported": {
      const a = decoded.args
      return { name: "MonitoringReported", ref, args: { id: a.id, onTime: a.on_time, disclosed: a.disclosed, rHash: a.r_hash } }
    }
    case "Verified": {
      const a = decoded.args
      return {
        name: "Verified",
        ref,
        args: { id: a.id, certifier: a.certifier, verifiedT: a.verified_t, criteriaPacked: a.criteria_packed, vHash: a.v_hash },
      }
    }
    case "CreditsIssued": {
      const a = decoded.args
      return {
        name: "CreditsIssued",
        ref,
        args: { id: a.id, entity: a.entity, ciBps: a.ci_bps, reward: a.reward, buffer: a.buffer, serialStart: a.serial_start },
      }
    }
    case "Revoked": {
      const a = decoded.args
      return { name: "Revoked", ref, args: { id: a.id, burned: a.burned, fromBuffer: a.from_buffer, reason: a.reason } }
    }
    case "Certified": {
      const a = decoded.args
      return { name: "Certified", ref, args: { entity: a.entity, year: a.year, gap: a.gap, retired: a.retired } }
    }
    default:
      return null
  }
}

function decodeCredit(log: RawLog, ref: LogRef): ChainEvent | null {
  const topics = log.topics as [Hex, ...Hex[]]
  let decoded
  try {
    decoded = decodeEventLog({ abi: carbonCreditAbi, topics, data: log.data })
  } catch (error) {
    if (isUnknownEvent(error)) return null
    throw error
  }
  if (decoded.eventName !== "Retired") return null
  const a = decoded.args
  return { name: "Retired", ref, args: { account: a.account, id: a.id, amount: a.amount, year: a.year, claimHash: a.claim_hash } }
}

function isUnknownEvent(error: unknown): boolean {
  return error instanceof Error && error.name === "AbiEventSignatureNotFoundError"
}
