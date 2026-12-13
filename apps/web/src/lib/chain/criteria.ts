/** Slot order of Verified.criteria_packed, low 16 bits first (Registry.vy:351-353). */
export const CRITERIA = [
  { key: "crr", label: "CRR", source: "certifier-attested" },
  { key: "time", label: "TIME", source: "on-chain" },
  { key: "fulf", label: "FULF", source: "on-chain" },
  { key: "comp", label: "COMP", source: "certifier-attested" },
  { key: "tran", label: "TRAN", source: "on-chain" },
  { key: "innovation", label: "Innovation", source: "certifier-attested" },
  { key: "alignment", label: "Alignment", source: "certifier-attested" },
  { key: "community", label: "Community", source: "certifier-attested" },
  { key: "consistency", label: "Consistency", source: "certifier-attested" },
  { key: "longTerm", label: "Long-term", source: "certifier-attested" },
] as const

export type CriterionKey = (typeof CRITERIA)[number]["key"]
export type Criterion = (typeof CRITERIA)[number] & { bps: number }

export function decodeCriteria(packed: bigint): Criterion[] {
  return CRITERIA.map((c, i) => ({ ...c, bps: Number((packed >> BigInt(16 * i)) & BigInt(0xffff)) }))
}

/** Basis points as a percentage with two decimals: 7525 becomes "75.25". */
export function formatBps(bps: bigint | number): string {
  const value = BigInt(bps)
  const sign = value < BigInt(0) ? "-" : ""
  const abs = value < BigInt(0) ? -value : value
  return `${sign}${abs / BigInt(100)}.${(abs % BigInt(100)).toString().padStart(2, "0")}`
}
