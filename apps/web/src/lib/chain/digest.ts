import { bytesToHex, hexToBytes, type Hex } from "viem"

import type { LogRef } from "./events"
import type { ProjectRecord } from "./snapshot"

export type DigestKind = "registration" | "validation" | "monitoring" | "verification"

export type DigestReference = {
  kind: DigestKind
  /** The digest exactly as its event logged it; null when missing or all zero. */
  digest: Hex | null
  ref: LogRef | null
}

const ZERO = /^0x0{64}$/i

function referenceOf(kind: DigestKind, entry: { ref: LogRef } | null, digest: Hex | undefined): DigestReference {
  return { kind, digest: digest && !ZERO.test(digest) ? digest : null, ref: entry?.ref ?? null }
}

/**
 * The document digests of one project, each from the event that wrote it.
 * Validation and verification both write v_hash; each keeps its own value.
 */
export function digestReferences(project: ProjectRecord): DigestReference[] {
  return [
    referenceOf("registration", project.registration, project.registration.pddHash),
    referenceOf("validation", project.validation, project.validation?.vHash),
    referenceOf("monitoring", project.monitoring, project.monitoring?.rHash),
    referenceOf("verification", project.verification, project.verification?.vHash),
  ]
}

export async function sha256(bytes: BufferSource): Promise<Hex> {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
}

export type DigestMatch = "match" | "mismatch" | "no-reference"

/**
 * Hashes a document with Web Crypto SHA-256 and compares all 32 bytes with the
 * logged digest. Hashing errors propagate; they are never reported as a mismatch.
 */
export async function compareDigest(bytes: BufferSource, digest: Hex | null): Promise<DigestMatch> {
  if (digest === null || ZERO.test(digest)) return "no-reference"
  const expected = hexToBytes(digest)
  if (expected.length !== 32) return "mismatch"
  const actual = hexToBytes(await sha256(bytes))
  let diff = 0
  for (let i = 0; i < 32; i += 1) diff |= actual[i] ^ expected[i]
  return diff === 0 ? "match" : "mismatch"
}
