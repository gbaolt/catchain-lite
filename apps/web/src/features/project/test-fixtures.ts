// Test-only project records shaped like the reader's output. Never imported by app code.
import { createHash } from "node:crypto"

import type { Hex } from "viem"

import { decodeCriteria, type ProjectEvent, type ProjectRecord, type Snapshot } from "@/lib/chain"
import { parseDeployment } from "@/lib/chain/chains"
import type { LogRef } from "@/lib/chain/events"

export const ENTITY = "0x32D8000000000000000000000000000000d832d8" as const
export const CERTIFIER = "0x87AC000000000000000000000000000000001e52" as const
export const ZERO_HASH: Hex = `0x${"0".repeat(64)}`

const encoder = new TextEncoder()
export const pdf = (text: string) => encoder.encode(`%PDF-1.7\n${text}\n%%EOF`)
export const sha256Hex = (bytes: Uint8Array): Hex => `0x${createHash("sha256").update(bytes).digest("hex")}`

/** Three distinct documents: validation and verification each wrote their own v_hash. */
export const VALIDATION_PDF = pdf("validation report for project 9")
export const MONITORING_PDF = pdf("monitoring report for project 9")
export const VERIFICATION_PDF = pdf("verification report for project 9")

/** All ten slots differ, so a swapped slot shows up. COMP sits at the 10,000 bps ceiling. */
export const CRITERIA_SLOTS = [8000, 7500, 7501, 10000, 8333, 8100, 8200, 8300, 8400, 7694]
const packed = CRITERIA_SLOTS.reduce((acc, v, i) => acc | (BigInt(v) << BigInt(16 * i)), 0n)

export function ref(block: number, logIndex = 0): LogRef {
  const hex = (n: number) => n.toString(16).padStart(64, "0")
  return {
    blockNumber: BigInt(block),
    blockHash: `0x${hex(block)}`,
    transactionHash: `0x${hex(block * 1000 + logIndex)}`,
    logIndex,
  }
}

/** Project 9 through ISSUED at 8,000 bps. Its registration logged a zero pdd_hash. */
export function issuedProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 9n,
    entity: ENTITY,
    year: 2026n,
    expectedT: 3000n,
    state: "ISSUED",
    certifier: CERTIFIER,
    registration: { pddHash: ZERO_HASH, ref: ref(749) },
    assignments: [{ certifier: CERTIFIER, ref: ref(750) }],
    validation: { ok: true, vHash: sha256Hex(VALIDATION_PDF), ref: ref(756) },
    monitoring: { onTime: true, disclosed: 5n, rHash: sha256Hex(MONITORING_PDF), ref: ref(808) },
    verification: {
      certifier: CERTIFIER,
      verifiedT: 3000n,
      criteriaPacked: packed,
      criteria: decodeCriteria(packed),
      vHash: sha256Hex(VERIFICATION_PDF),
      ref: ref(839),
    },
    issuance: {
      ciBps: 8000n,
      reward: 2400n,
      buffer: 600n,
      gross: 3000n,
      serialStart: 24_917n,
      serialEnd: 27_916n,
      ref: ref(842),
    },
    retired: 0n,
    revocation: null,
    ...overrides,
  }
}

/** The events a reader would hold for this record, in chain order. */
export function eventsOf(p: ProjectRecord): ProjectEvent[] {
  const id = p.id
  const events: ProjectEvent[] = [
    {
      name: "ProjectRegistered",
      ref: p.registration.ref,
      args: { id, entity: p.entity, year: p.year, expectedT: p.expectedT, pddHash: p.registration.pddHash },
    },
    ...p.assignments.map((a): ProjectEvent => ({ name: "CertifierAssigned", ref: a.ref, args: { id, certifier: a.certifier } })),
  ]
  if (p.validation) events.push({ name: "ProjectValidated", ref: p.validation.ref, args: { id, ok: p.validation.ok, vHash: p.validation.vHash } })
  if (p.monitoring) {
    const m = p.monitoring
    events.push({ name: "MonitoringReported", ref: m.ref, args: { id, onTime: m.onTime, disclosed: m.disclosed, rHash: m.rHash } })
  }
  if (p.verification) {
    const v = p.verification
    events.push({
      name: "Verified",
      ref: v.ref,
      args: { id, certifier: v.certifier, verifiedT: v.verifiedT, criteriaPacked: v.criteriaPacked, vHash: v.vHash },
    })
  }
  if (p.issuance) {
    const i = p.issuance
    events.push({
      name: "CreditsIssued",
      ref: i.ref,
      args: { id, entity: p.entity, ciBps: i.ciBps, reward: i.reward, buffer: i.buffer, serialStart: i.serialStart },
    })
  }
  if (p.revocation) {
    const r = p.revocation
    events.push({ name: "Revoked", ref: r.ref, args: { id, burned: r.burned, fromBuffer: r.fromBuffer, reason: r.reason } })
  }
  return events
}

/** A snapshot holding only the given projects. Totals are not under test here. */
export function snapshotOf(projects: ProjectRecord[], head = 900n): Snapshot {
  const deployment = parseDeployment({
    chainId: 31337,
    registry: "0x1111111111111111111111111111111111111111",
    carbonCredit: "0x2222222222222222222222222222222222222222",
    credibilityIndex: "0x3333333333333333333333333333333333333333",
    deployBlock: 1,
  })
  if (deployment === null) throw new Error("fixture deployment is invalid")
  const zeroCounts = { ProjectRegistered: 0, CertifierAssigned: 0, ProjectValidated: 0, MonitoringReported: 0, Verified: 0, CreditsIssued: 0, Revoked: 0, Retired: 0, Certified: 0 }
  const stateCounts = { REGISTERED: 0, ASSIGNED: 0, VALIDATED: 0, REJECTED: 0, REPORTED: 0, VERIFIED: 0, ISSUED: 0, REVOKED: 0 }
  return {
    key: `fixture:${head}`,
    chainId: 31337,
    deployment,
    head: { number: head, hash: ref(Number(head)).blockHash },
    totals: { projects: projects.length, reward: 0n, buffer: 0n, gross: 0n, retired: 0n, revokedBurned: 0n, revokedFromBuffer: 0n, revoked: 0n },
    eventCounts: zeroCounts,
    stateCounts,
    projects: new Map(projects.map((p) => [p.id, p])),
    events: projects.flatMap(eventsOf),
    certifications: [],
  }
}
