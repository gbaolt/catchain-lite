import { readFileSync } from "node:fs"

/** What seed_lifecycle.py read back from the chain with its own eth_getLogs and decoding. */
export type Evidence = {
  chainId: number
  registry: string
  carbonCredit: string
  credibilityIndex: string
  startBlock: number
  deployBlock: number
  endBlock: number
  endBlockHash: string
  /** Project k registered a PDD whose bytes are `pdd-${labelPrefix}-${k}`. */
  labelPrefix: string
  rejected: string[]
  revoked: string[]
  issued: string[]
  /** One per CreditsIssued log, in chain order. */
  issuances: { id: string; reward: string; buffer: string; ciBps: string }[]
  registered: { id: string; pddHash: string }[]
  counts: Record<"ProjectRegistered" | "CreditsIssued" | "Revoked" | "Retired" | "Certified", number>
  /** Decimal strings, so no total rounds through a JSON number. */
  totals: Record<"gross" | "reward" | "buffer" | "retired" | "revokedBurned" | "revokedFromBuffer" | "outstanding", string>
}

/**
 * The seeded deployment's evidence when run-loaded.mjs started this run, else null.
 * Specs that need a deployment skip on null; specs that need none skip otherwise.
 */
export function loadEvidence(): Evidence | null {
  const path = process.env.CATCHAIN_EVIDENCE
  return path ? (JSON.parse(readFileSync(path, "utf-8")) as Evidence) : null
}

const quantity = new Intl.NumberFormat("en-US")

/** A total as the dashboard prints it. */
export function formatTotal(value: string): string {
  return quantity.format(BigInt(value))
}
