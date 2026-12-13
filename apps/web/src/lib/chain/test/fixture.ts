// Test-only log fixture: a fixed CATchain-Lite history encoded with the real
// generated ABIs, plus an in-memory ChainReader over it.
import {
  encodeAbiParameters,
  encodeEventTopics,
  keccak256,
  stringToHex,
  type Abi,
  type Address,
  type Hex,
} from "viem"

import { parseDeployment, type Deployment } from "../chains"
import { carbonCreditAbi, registryAbi } from "../contracts"
import type { RawLog } from "../events"
import type { ChainReader, OnChainProject } from "../snapshot"

export const REGISTRY: Address = "0x1111111111111111111111111111111111111111"
export const CREDIT: Address = "0x2222222222222222222222222222222222222222"
export const INDEX: Address = "0x3333333333333333333333333333333333333333"
const STRANGER: Address = "0x4444444444444444444444444444444444444444"

export const E1: Address = "0xE100000000000000000000000000000000000001"
export const E2: Address = "0xe200000000000000000000000000000000000002"
export const K1: Address = "0xC100000000000000000000000000000000000001"
export const K2: Address = "0xc200000000000000000000000000000000000002"
export const K3: Address = "0xC300000000000000000000000000000000000003"
const BUFFER: Address = "0xB000000000000000000000000000000000000000"
const ZERO: Address = "0x0000000000000000000000000000000000000000"

export const DEPLOY_BLOCK = BigInt(100)

export const deployment: Deployment = parseDeployment({
  chainId: 31337,
  registry: REGISTRY,
  carbonCredit: CREDIT,
  credibilityIndex: INDEX,
  deployBlock: 100,
})!

export const doc = (label: string): Hex => keccak256(stringToHex(label))
export const ZERO_HASH: Hex = `0x${"0".repeat(64)}`

/** Packs criteria exactly like Registry.verifyProject, low slot first. */
export function packCriteria(slots: number[]): bigint {
  return slots.reduce((acc, v, i) => acc | (BigInt(v) << BigInt(16 * i)), BigInt(0))
}
export const CRITERIA_P1 = [7500, 10000, 10000, 10000, 8333, 6000, 7000, 8000, 9000, 9500]
export const CRITERIA_P3 = [5000, 10000, 5000, 0, 5000, 1000, 2000, 3000, 4000, 5000]

type Entry = { block: number; tx: number; address: Address; abi: Abi; event: string; args: Record<string, unknown> }

const b = BigInt

/** History in chain order. tx numbers are unique within a block. */
export const HISTORY: Entry[] = [
  r(101, 1, "GoalPublished", { entity: E1, year: b(2027), target_t: b(900), doc_hash: doc("goal") }),
  // Project 1: full life cycle, retired, then revoked from ISSUED.
  r(101, 2, "ProjectRegistered", { id: b(1), entity: E1, year: b(2027), expected_t: b(1000), pdd_hash: doc("pdd-1") }),
  // Project 2: rejected at validation.
  r(101, 3, "ProjectRegistered", { id: b(2), entity: E2, year: b(2027), expected_t: b(500), pdd_hash: doc("pdd-2") }),
  r(102, 1, "CertifierAssigned", { id: b(1), certifier: K1 }),
  r(102, 2, "CertifierAssigned", { id: b(2), certifier: K2 }),
  r(103, 1, "ProjectValidated", { id: b(1), ok: true, v_hash: doc("val-1") }),
  r(103, 2, "ProjectValidated", { id: b(2), ok: false, v_hash: doc("reject-2") }),
  r(104, 1, "MonitoringReported", { id: b(1), on_time: true, disclosed: b(5), r_hash: doc("report-1") }),
  r(105, 1, "Verified", { id: b(1), certifier: K1, verified_t: b(1000), criteria_packed: packCriteria(CRITERIA_P1), v_hash: doc("verify-1") }),
  c(106, 1, "TransferSingle", { _operator: REGISTRY, _from: ZERO, _to: BUFFER, _id: b(1), _value: b(250) }),
  c(106, 1, "TransferSingle", { _operator: REGISTRY, _from: ZERO, _to: E1, _id: b(1), _value: b(750) }),
  r(106, 1, "CreditsIssued", { id: b(1), entity: E1, ci_bps: b(7500), reward: b(750), buffer: b(250), serial_start: b(1) }),
  c(107, 1, "Retired", { account: E1, id: b(1), amount: b(100), year: b(2027), claim_hash: doc("claim-1") }),
  // Project 3: reassigned after its certifier lost the role, revoked from VERIFIED.
  r(108, 1, "ProjectRegistered", { id: b(3), entity: E2, year: b(2027), expected_t: b(400), pdd_hash: doc("pdd-3") }),
  r(108, 2, "CertifierAssigned", { id: b(3), certifier: K1 }),
  r(109, 1, "CertifierAssigned", { id: b(3), certifier: K3 }),
  c(110, 1, "TransferSingle", { _operator: REGISTRY, _from: E1, _to: ZERO, _id: b(1), _value: b(650) }),
  r(110, 1, "Revoked", { id: b(1), burned: b(650), from_buffer: b(100), reason: doc("audit-1") }),
  r(111, 1, "ProjectValidated", { id: b(3), ok: true, v_hash: doc("val-3") }),
  r(112, 1, "MonitoringReported", { id: b(3), on_time: false, disclosed: b(3), r_hash: ZERO_HASH }),
  r(113, 1, "Verified", { id: b(3), certifier: K3, verified_t: b(200), criteria_packed: packCriteria(CRITERIA_P3), v_hash: doc("verify-3") }),
  r(114, 1, "Revoked", { id: b(3), burned: b(0), from_buffer: b(0), reason: doc("fraud-3") }),
  // Project 4: on-chain certifier differs from its only CertifierAssigned event.
  r(115, 1, "ProjectRegistered", { id: b(4), entity: E1, year: b(2028), expected_t: b(300), pdd_hash: doc("pdd-4") }),
  r(116, 1, "CertifierAssigned", { id: b(4), certifier: K2 }),
  // Project 5: issued and retired by two holders.
  r(117, 1, "ProjectRegistered", { id: b(5), entity: E2, year: b(2027), expected_t: b(1000), pdd_hash: doc("pdd-5") }),
  r(117, 2, "CertifierAssigned", { id: b(5), certifier: K1 }),
  r(118, 1, "ProjectValidated", { id: b(5), ok: true, v_hash: doc("val-5") }),
  r(118, 2, "MonitoringReported", { id: b(5), on_time: true, disclosed: b(6), r_hash: doc("report-5") }),
  r(119, 1, "Verified", { id: b(5), certifier: K1, verified_t: b(1000), criteria_packed: packCriteria(CRITERIA_P1), v_hash: doc("verify-5") }),
  r(119, 2, "CreditsIssued", { id: b(5), entity: E2, ci_bps: b(6000), reward: b(600), buffer: b(400), serial_start: b(1001) }),
  c(120, 1, "Retired", { account: E2, id: b(5), amount: b(50), year: b(2027), claim_hash: doc("claim-5a") }),
  c(121, 1, "Retired", { account: E1, id: b(5), amount: b(25), year: b(2027), claim_hash: doc("claim-5b") }),
  r(122, 1, "Certified", { entity: E2, year: b(2027), gap: b(40), retired: b(50) }),
  // A foreign contract's log in range must be ignored.
  { block: 123, tx: 1, address: STRANGER, abi: registryAbi as Abi, event: "Revoked", args: { id: b(9), burned: b(999), from_buffer: b(1), reason: doc("x") } },
]

/** Project 4's certifier changed on chain without a CertifierAssigned event. */
const SILENT_REASSIGNMENT = new Map<bigint, Address>([[BigInt(4), K3]])

/** Contract state the entries leave behind, as projects(id) and CarbonCredit counters report it. */
export function deriveOnChain(entries: Entry[]): Map<bigint, OnChainProject> {
  const out = new Map<bigint, OnChainProject>()
  const zero = b(0)
  for (const e of entries) {
    if (e.address !== REGISTRY && e.address !== CREDIT) continue
    const a = e.args as Record<string, never>
    const id = a.id as bigint | undefined
    if (id === undefined || e.event === "TransferSingle") continue
    if (e.event === "ProjectRegistered") {
      out.set(id, {
        state: 1,
        certifier: SILENT_REASSIGNMENT.get(id) ?? ZERO,
        pddHash: a.pdd_hash,
        vHash: ZERO_HASH,
        rHash: ZERO_HASH,
        verifiedT: zero,
        criteriaPacked: zero,
        ciBps: zero,
        reward: zero,
        minted: zero,
        retired: zero,
        revoked: zero,
      })
      continue
    }
    const p = out.get(id)!
    if (e.event === "CertifierAssigned") {
      p.certifier = SILENT_REASSIGNMENT.get(id) ?? a.certifier
      if (p.state === 1) p.state = 2
    }
    if (e.event === "ProjectValidated") Object.assign(p, { vHash: a.v_hash, state: a.ok ? 3 : 4 })
    if (e.event === "MonitoringReported") p.state = 5
    if (e.event === "Verified") p.state = 6
    if (e.event === "CreditsIssued") p.state = 7
    if (e.event === "Revoked") p.state = 8
    if (e.event === "MonitoringReported") p.rHash = a.r_hash
    if (e.event === "Verified") Object.assign(p, { vHash: a.v_hash, verifiedT: a.verified_t, criteriaPacked: a.criteria_packed })
    if (e.event === "CreditsIssued") Object.assign(p, { ciBps: a.ci_bps, reward: a.reward, minted: (a.reward as bigint) + (a.buffer as bigint) })
    if (e.event === "Retired") p.retired += a.amount as bigint
    if (e.event === "Revoked") p.revoked += (a.burned as bigint) + (a.from_buffer as bigint)
  }
  return out
}

export const ON_CHAIN: ReadonlyMap<bigint, OnChainProject> = deriveOnChain(HISTORY)

export const HEAD = 125

function r(block: number, tx: number, event: string, args: Record<string, unknown>): Entry {
  return { block, tx, address: REGISTRY, abi: registryAbi as Abi, event, args }
}
function c(block: number, tx: number, event: string, args: Record<string, unknown>): Entry {
  return { block, tx, address: CREDIT, abi: carbonCreditAbi as Abi, event, args }
}

function encodeEntry(entry: Entry): { topics: Hex[]; data: Hex } {
  const def = entry.abi.find((x) => x.type === "event" && x.name === entry.event)
  if (!def || def.type !== "event") throw new Error(`no event ${entry.event}`)
  const topics = encodeEventTopics({ abi: [def], eventName: entry.event, args: entry.args } as never) as Hex[]
  const plain = def.inputs.filter((i) => !i.indexed)
  const data = encodeAbiParameters(plain, plain.map((i) => entry.args[i.name!]))
  return { topics, data }
}

export const blockHash = (seed: string, n: bigint | number): Hex => keccak256(stringToHex(`${seed}:${n}`))
const txHash = (seed: string, block: number, tx: number): Hex => keccak256(stringToHex(`${seed}:tx:${block}:${tx}`))

/** Encodes entries as eth_getLogs rows; log indexes count up across each block. */
export function encodeLogs(seed: string, entries: Entry[] = HISTORY): RawLog[] {
  const nextIndex = new Map<number, number>()
  return entries.map((e) => {
    const logIndex = nextIndex.get(e.block) ?? 0
    nextIndex.set(e.block, logIndex + 1)
    return {
      address: e.address,
      ...encodeEntry(e),
      blockNumber: BigInt(e.block),
      blockHash: blockHash(seed, e.block),
      transactionHash: txHash(seed, e.block, e.tx),
      logIndex,
    }
  })
}

export type FakeChain = {
  seed: string
  head: number
  logs: RawLog[]
  onChain: ReadonlyMap<bigint, OnChainProject>
  nextId: bigint
  chainId?: number
}

export type FakeOptions = {
  /** Extra blocks returned on each side of every requested range. */
  overlap?: number
  /** Ranges "from-to" that fail on their first request. */
  failOnce?: Set<string>
  /** Ranges "from-to" that always fail. */
  failAlways?: Set<string>
  /** Return logs in reverse order to prove the reader sorts them. */
  reverse?: boolean
  /** Called before each recheck of the head; may swap the chain. */
  onRecheck?: () => void
}

/** In-memory ChainReader. `chain` can be swapped mid-test to simulate a reset or reorg. */
export function fakeReader(state: { chain: FakeChain }, options: FakeOptions = {}) {
  const calls: {
    getLogs: string[]
    readProjects: bigint[][]
    getBlock: (bigint | "latest")[]
    /** Block number of every readNextId and readProjects call. */
    stateBlocks: bigint[]
  } = { getLogs: [], readProjects: [], getBlock: [], stateBlocks: [] }
  let headRead = false
  const reader: ChainReader = {
    async getChainId() {
      return state.chain.chainId ?? 31337
    },
    async getBlock(at) {
      calls.getBlock.push(at)
      if (at !== "latest" && headRead && BigInt(state.chain.head) === at) options.onRecheck?.()
      const { seed, head } = state.chain
      const n = at === "latest" ? BigInt(head) : at
      if (at === "latest") headRead = true
      if (n > BigInt(head)) return null
      return { number: n, hash: blockHash(seed, n) }
    },
    async getLogs(from, to) {
      const range = `${from}-${to}`
      calls.getLogs.push(range)
      if (options.failAlways?.has(range)) throw new Error(`range ${range} too large`)
      if (options.failOnce?.delete(range)) throw new Error(`range ${range} timed out`)
      const pad = BigInt(options.overlap ?? 0)
      const rows = state.chain.logs.filter((l) => l.blockNumber! >= from - pad && l.blockNumber! <= to + pad)
      return options.reverse ? rows.reverse() : rows
    },
    async readNextId(blockNumber) {
      calls.stateBlocks.push(blockNumber)
      return state.chain.nextId
    },
    async readProjects(ids, blockNumber) {
      calls.stateBlocks.push(blockNumber)
      calls.readProjects.push([...ids])
      return ids.map((id) => {
        const p = state.chain.onChain.get(id)
        if (!p) throw new Error(`no project ${id}`)
        return p
      })
    },
  }
  return { reader, calls }
}

export function fullChain(seed = "main", head = HEAD): FakeChain {
  return { seed, head, logs: encodeLogs(seed), onChain: ON_CHAIN, nextId: BigInt(6) }
}

/** The fixture cut at a block: only entries at or below it. */
export function chainAt(seed: string, head: number): FakeChain {
  const entries = HISTORY.filter((e) => e.block <= head)
  const onChain = deriveOnChain(entries)
  return { seed, head, logs: encodeLogs(seed, entries), onChain, nextId: BigInt(onChain.size + 1) }
}
